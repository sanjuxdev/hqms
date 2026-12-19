"""Authentication, session, CSRF, and auth-audit business rules."""

from __future__ import annotations

import hashlib
import hmac
import re
import secrets
import time
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from sqlalchemy.orm import Session

from app.config import settings
from app.errors import (
    Conflict,
    Forbidden,
    InvalidCredentials,
    InvalidInput,
    NotFound,
    RateLimited,
    Unauthenticated,
)
from app.models import User, UserSession
from app.repositories import (
    AuthEventRepository,
    UserRepository,
    UserSessionRepository,
)
from app.services.queue_service import utcnow

PASSWORD_HASHER = PasswordHasher()
MIN_PASSWORD_LENGTH = 8
LAST_SEEN_WRITE_SECONDS = 60
PATIENT_USERNAME_RE = re.compile(r"^[a-z0-9._-]{3,64}$")

ROLE_PERMISSIONS: dict[str, tuple[str, ...]] = {
    "PATIENT": (),
    "ADMIN": (
        "queue:read",
        "queue:register",
        "queue:cancel",
        "queue:call",
        "queue:transition",
        "queue:override",
        "doctors:read",
        "doctors:manage",
        "users:manage",
        "analytics:read",
        "audit:read",
        "settings:manage",
        "simulation:use",
    ),
    "RECEPTIONIST": ("queue:read", "queue:register", "queue:cancel", "doctors:read"),
    "DOCTOR": ("queue:read", "queue:call", "queue:transition", "doctors:read"),
    "VIEWER": ("queue:read", "doctors:read", "analytics:read", "audit:read"),
}


def hash_token(token: str) -> str:
    """Return the SHA-256 hash stored for an opaque cookie token."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def hash_password(password: str) -> str:
    """Hash a staff password with Argon2id; never store the plaintext."""
    return PASSWORD_HASHER.hash(password)


def verify_password(password_hash: str | None, password: str) -> bool:
    """Constant-time password verification that tolerates malformed hashes."""
    if not password_hash:
        return False
    try:
        return PASSWORD_HASHER.verify(password_hash, password)
    except (VerifyMismatchError, InvalidHashError, ValueError):
        return False


def check_password_policy(password: str) -> None:
    """Reject short or whitespace-only passwords before hashing."""
    if len(password) < MIN_PASSWORD_LENGTH or not password.strip():
        raise InvalidInput(
            f"Password must be at least {MIN_PASSWORD_LENGTH} characters and not blank"
        )


class LoginRateLimiter:
    """Small in-process failed-login limiter; the audit log keeps the durable trail."""

    def __init__(self, limit: int, window_seconds: int) -> None:
        self.limit = max(1, limit)
        self.window_seconds = max(1, window_seconds)
        self._failures: dict[str, list[float]] = {}

    def check(self, key: str) -> None:
        """Raise when the key has reached the failure limit inside the window."""
        now = time.monotonic()
        recent = [
            stamp
            for stamp in self._failures.get(key, [])
            if now - stamp < self.window_seconds
        ]
        self._failures[key] = recent
        if len(recent) >= self.limit:
            raise RateLimited("Too many failed sign-in attempts. Try again shortly.")

    def fail(self, key: str) -> None:
        """Record one failed attempt."""
        self._failures.setdefault(key, []).append(time.monotonic())

    def reset(self, key: str) -> None:
        """Clear failures after a successful sign-in."""
        self._failures.pop(key, None)


_LOGIN_LIMITER = LoginRateLimiter(
    settings.login_rate_limit, settings.login_rate_window_seconds
)


@dataclass(frozen=True)
class IssuedSession:
    """Raw cookie values that must only travel to the browser over HTTPS."""

    user: User
    token: str
    csrf_token: str
    expires_at: datetime


class AuthService:
    """Own every authentication decision; routers never touch password state."""

    def __init__(
        self,
        session: Session,
        *,
        clock=utcnow,
        session_ttl_days: int | None = None,
        rate_limiter: LoginRateLimiter | None = None,
    ) -> None:
        self.session = session
        self.clock = clock
        self.session_ttl_days = session_ttl_days or settings.session_ttl_days
        self.users = UserRepository(session)
        self.sessions = UserSessionRepository(session)
        self.events = AuthEventRepository(session)
        self.rate_limiter = rate_limiter or _LOGIN_LIMITER

    # --------------------------------------------------------------- sign-in

    def login_local(
        self, identifier: str, password: str, *, source: str = "local"
    ) -> IssuedSession:
        """Verify a seeded username/email and password, then issue a session."""
        key = identifier.strip().casefold()
        self.rate_limiter.check(key)
        user = self.users.find_login(identifier.strip())
        now = self.clock()
        if user is None or not user.is_active or not verify_password(user.password_hash, password):
            self.rate_limiter.fail(key)
            self.events.add(
                event_type="LOGIN_FAILED",
                occurred_at=now,
                actor_user_id=user.id if user else None,
                detail=f"source={source}",
            )
            self.session.commit()
            raise InvalidCredentials("Those details do not match an active account")
        self.rate_limiter.reset(key)
        issued = self._issue_session(user, now)
        self.users.set_last_login(user, now)
        self.events.add(
            event_type="LOGIN_SUCCESS",
            occurred_at=now,
            actor_user_id=user.id,
            detail=f"source={source}",
        )
        self.session.commit()
        return issued

    def login_supabase(self, email: str, password: str) -> IssuedSession:
        """Verify credentials through Supabase and map the subject to a local role."""
        from app.services.supabase_auth import SupabaseAuthAdapter

        adapter = SupabaseAuthAdapter()
        identity = adapter.sign_in(email, password)
        return self.login_identity(identity.subject, identity.email, source="supabase")

    def login_identity(self, subject: str, email: str, *, source: str) -> IssuedSession:
        """Map a verified external identity to a local role and issue a session."""
        now = self.clock()
        user = self.users.get_by_auth_subject(subject) or self.users.get_by_email(email)
        if user is None or not user.is_active:
            self.events.add(
                event_type="LOGIN_FAILED",
                occurred_at=now,
                detail=f"source={source} unknown-or-inactive-user",
            )
            self.session.commit()
            raise InvalidCredentials("Those details do not match an active account")
        if user.auth_subject is None:
            user.auth_subject = subject
        if user.email is None:
            user.email = email
        issued = self._issue_session(user, now)
        self.users.set_last_login(user, now)
        self.events.add(
            event_type="LOGIN_SUCCESS",
            occurred_at=now,
            actor_user_id=user.id,
            detail=f"source={source}",
        )
        self.session.commit()
        return issued

    def register_patient(self, username: str, password: str) -> IssuedSession:
        """Create a PII-free patient account and issue the same session cookies as sign-in."""
        clean_username = username.strip().casefold()
        if not PATIENT_USERNAME_RE.fullmatch(clean_username):
            raise InvalidInput(
                "Username must be 3-64 characters using lowercase letters, "
                "numbers, dot, dash, or underscore"
            )
        check_password_policy(password)
        if self.users.get_by_username(clean_username) is not None:
            raise Conflict("That username already exists")
        now = self.clock()
        user = self.users.add(
            username=clean_username,
            email=None,
            password_hash=hash_password(password),
            role="PATIENT",
            doctor_id=None,
            is_active=True,
            now=now,
        )
        self.users.set_last_login(user, now)
        self.events.add(
            event_type="USER_CREATED",
            occurred_at=now,
            actor_user_id=user.id,
            target_user_id=user.id,
            detail="source=patient-register",
        )
        issued = self._issue_session(user, now)
        self.session.commit()
        return issued

    def _issue_session(self, user: User, now: datetime) -> IssuedSession:
        """Create an opaque session token and matching CSRF token."""
        token = secrets.token_urlsafe(32)
        csrf_token = secrets.token_urlsafe(32)
        expires_at = now + timedelta(days=self.session_ttl_days)
        self.sessions.add(
            user_id=user.id,
            token_hash=hash_token(token),
            csrf_hash=hash_token(csrf_token),
            created_at=now,
            expires_at=expires_at,
        )
        return IssuedSession(user=user, token=token, csrf_token=csrf_token, expires_at=expires_at)

    # -------------------------------------------------------------- sessions

    def authenticate(self, token: str | None) -> tuple[User, UserSession]:
        """Resolve a cookie token to an active user and live session."""
        if not token:
            raise Unauthenticated("Sign in to continue")
        record = self.sessions.get_by_token_hash(hash_token(token))
        if record is None or record.revoked_at is not None:
            raise Unauthenticated("Your session is no longer valid")
        now = self.clock()
        if record.expires_at <= now:
            self.sessions.revoke(record, now)
            self.session.commit()
            raise Unauthenticated("Your session has expired")
        user = self.users.get(record.user_id)
        if user is None or not user.is_active:
            self.sessions.revoke(record, now)
            self.session.commit()
            raise Unauthenticated("This account is no longer active")
        if (now - record.last_seen_at).total_seconds() >= LAST_SEEN_WRITE_SECONDS:
            record.last_seen_at = now
            self.session.commit()
        return user, record

    def verify_csrf(self, record: UserSession, csrf_token: str | None) -> None:
        """Reject a mutating request whose readable CSRF cookie does not match."""
        if not csrf_token or not hmac.compare_digest(record.csrf_hash, hash_token(csrf_token)):
            raise Forbidden("CSRF token missing or invalid")

    def logout(self, record: UserSession) -> None:
        """Revoke the current session and append an audit event."""
        now = self.clock()
        self.sessions.revoke(record, now)
        self.events.add(
            event_type="LOGOUT",
            occurred_at=now,
            actor_user_id=record.user_id,
        )
        self.session.commit()

    def list_sessions(self, user_id: str) -> list[UserSession]:
        """Return only this user's live sessions."""
        now = self.clock()
        return [
            record
            for record in self.sessions.list_for_user(user_id)
            if record.revoked_at is None and record.expires_at > now
        ]

    def revoke_session(self, *, user_id: str, session_id: str, actor: User) -> None:
        """Revoke one of the actor's sessions, or any session for an admin."""
        record = self.sessions.get(session_id)
        if record is None or record.user_id != user_id:
            raise NotFound("Session not found")
        if actor.id != user_id and actor.role != "ADMIN":
            raise Forbidden("You cannot revoke another user's session")
        self.sessions.revoke(record, self.clock())
        self.events.add(
            event_type="SESSION_REVOKED",
            occurred_at=self.clock(),
            actor_user_id=actor.id,
            target_user_id=user_id,
            detail=f"session={session_id}",
        )
        self.session.commit()

    # --------------------------------------------------------------- password

    def change_password(
        self,
        *,
        user: User,
        current_password: str,
        new_password: str,
        current_session_id: str,
    ) -> None:
        """Rotate a local password and revoke every other live session."""
        if not verify_password(user.password_hash, current_password):
            raise InvalidCredentials("Current password is incorrect")
        check_password_policy(new_password)
        if hmac.compare_digest(current_password, new_password):
            raise InvalidInput("New password must differ from the current password")
        now = self.clock()
        user.password_hash = hash_password(new_password)
        self.sessions.revoke_all_for_user(
            user.id, now, except_session_id=current_session_id
        )
        self.events.add(
            event_type="PASSWORD_CHANGED",
            occurred_at=now,
            actor_user_id=user.id,
        )
        self.session.commit()

    def record_event(
        self,
        event_type: str,
        *,
        actor: User | None = None,
        target_user_id: str | None = None,
        detail: str | None = None,
    ) -> None:
        """Append one account-management audit event and commit."""
        self.events.add(
            event_type=event_type,
            occurred_at=self.clock(),
            actor_user_id=actor.id if actor else None,
            target_user_id=target_user_id,
            detail=detail,
        )
        self.session.commit()


def require_capability(role: str, capability: str) -> None:
    """Raise Forbidden when a role does not hold a capability."""
    if capability not in ROLE_PERMISSIONS.get(role, ()):
        raise Forbidden("Your role cannot perform this action")


def ensure_admin_count_after_change(
    *,
    target_role: str,
    target_active: bool,
    new_role: str,
    new_active: bool,
    active_admin_count: int,
) -> None:
    """Block removing the final active administrator, including self-demotion."""
    was_admin = target_role == "ADMIN" and target_active
    stays_admin = new_role == "ADMIN" and new_active
    if was_admin and not stays_admin and active_admin_count <= 1:
        raise Conflict("The last active administrator cannot be demoted or disabled")


def session_summary(record: UserSession) -> dict[str, Any]:
    """Serialize a session record without exposing hashes."""
    return {
        "id": record.id,
        "created_at": record.created_at,
        "last_seen_at": record.last_seen_at,
        "expires_at": record.expires_at,
        "current": False,
    }
