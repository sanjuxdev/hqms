"""Staff account, role, and password administration rules."""

from __future__ import annotations

import re
import secrets
from typing import Any

from sqlalchemy.orm import Session

from app.errors import Conflict, InvalidInput, NotFound
from app.models import User
from app.repositories import (
    AuthEventRepository,
    QueueRepository,
    UserRepository,
    UserSessionRepository,
)
from app.services.auth_service import (
    check_password_policy,
    ensure_admin_count_after_change,
    hash_password,
)
from app.services.queue_service import utcnow

ROLES = ("ADMIN", "RECEPTIONIST", "DOCTOR", "VIEWER")
USERNAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{2,63}$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
TEMP_PASSWORD_BYTES = 12


def _validate_role(role: str) -> str:
    value = role.upper().strip()
    if value not in ROLES:
        raise InvalidInput("Role must be ADMIN, RECEPTIONIST, DOCTOR, or VIEWER")
    return value


def _validate_username(username: str) -> str:
    value = username.strip().lower()
    if not USERNAME_RE.match(value):
        raise InvalidInput(
            "Username must be 3-64 characters using lowercase letters, "
            "numbers, dot, dash, or underscore"
        )
    return value


def _validate_email(email: str | None) -> str | None:
    if email is None or not email.strip():
        return None
    value = email.strip().lower()
    if not EMAIL_RE.match(value) or len(value) > 255:
        raise InvalidInput("Enter a valid staff email address")
    return value


class UserService:
    """Admin-only staff lifecycle operations with audit and last-admin safety."""

    def __init__(self, session: Session, *, clock=utcnow) -> None:
        self.session = session
        self.clock = clock
        self.users = UserRepository(session)
        self.sessions = UserSessionRepository(session)
        self.doctors = QueueRepository(session)
        self.events = AuthEventRepository(session)

    def list_users(
        self,
        *,
        role: str | None = None,
        is_active: bool | None = None,
        search: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[User], int]:
        """Return a filtered staff page; only admins reach this service."""
        if role is not None:
            role = _validate_role(role)
        return self.users.list(
            role=role, is_active=is_active, search=search, limit=limit, offset=offset
        )

    def get_user(self, user_id: str) -> User:
        """Return a user or raise NotFound."""
        user = self.users.get(user_id)
        if user is None:
            raise NotFound("User not found")
        return user

    def _resolve_doctor(self, role: str, doctor_id: int | None) -> int | None:
        if role != "DOCTOR":
            return None
        if doctor_id is None:
            raise InvalidInput("A doctor account must be linked to a doctor/room")
        doctor = self.doctors.get_doctor(doctor_id)
        if doctor is None:
            raise InvalidInput("Linked doctor/room does not exist")
        return doctor_id

    def create_user(
        self,
        *,
        actor: User,
        username: str,
        role: str,
        email: str | None = None,
        doctor_id: int | None = None,
        password: str | None = None,
        is_active: bool = True,
    ) -> tuple[User, str | None]:
        """Create a staff account; in local mode return a one-time temp password."""
        clean_role = _validate_role(role)
        clean_username = _validate_username(username)
        clean_email = _validate_email(email)
        if self.users.get_by_username(clean_username) is not None:
            raise Conflict("That username already exists")
        if clean_email and self.users.get_by_email(clean_email) is not None:
            raise Conflict("That email already exists")
        linked_doctor = self._resolve_doctor(clean_role, doctor_id)

        temp_password: str | None = None
        if password is not None:
            check_password_policy(password)
            password_hash = hash_password(password)
        else:
            temp_password = secrets.token_urlsafe(TEMP_PASSWORD_BYTES)
            password_hash = hash_password(temp_password)

        now = self.clock()
        user = self.users.add(
            username=clean_username,
            email=clean_email,
            password_hash=password_hash,
            role=clean_role,
            doctor_id=linked_doctor,
            is_active=is_active,
            now=now,
        )
        self.events.add(
            event_type="USER_CREATED",
            occurred_at=now,
            actor_user_id=actor.id,
            target_user_id=user.id,
            detail=f"role={clean_role}",
        )
        self.session.commit()
        return user, temp_password

    def update_user(
        self,
        *,
        actor: User,
        user_id: str,
        role: str | None = None,
        doctor_id: int | None = None,
        is_active: bool | None = None,
        email: str | None = None,
    ) -> User:
        """Update role, doctor link, email, or active flag with safety guards."""
        user = self.get_user(user_id)
        new_role = _validate_role(role) if role is not None else user.role
        new_active = user.is_active if is_active is None else is_active
        ensure_admin_count_after_change(
            target_role=user.role,
            target_active=user.is_active,
            new_role=new_role,
            new_active=new_active,
            active_admin_count=self.users.count_active_admins(),
        )
        if email is not None:
            clean_email = _validate_email(email)
            existing = self.users.get_by_email(clean_email) if clean_email else None
            if existing is not None and existing.id != user.id:
                raise Conflict("That email already exists")
            user.email = clean_email
        if role is not None:
            desired_doctor = doctor_id if doctor_id is not None else user.doctor_id
            linked_doctor = self._resolve_doctor(new_role, desired_doctor)
            user.role = new_role
            user.doctor_id = linked_doctor
        elif doctor_id is not None:
            user.doctor_id = self._resolve_doctor(new_role, doctor_id)
        if is_active is not None:
            user.is_active = is_active

        now = self.clock()
        if not user.is_active:
            self.sessions.revoke_all_for_user(user.id, now)
        self.events.add(
            event_type="USER_UPDATED",
            occurred_at=now,
            actor_user_id=actor.id,
            target_user_id=user.id,
            detail=f"role={user.role} active={user.is_active}",
        )
        self.session.commit()
        return user

    def reset_password(self, *, actor: User, user_id: str) -> str:
        """Issue a new one-time local password and revoke all live sessions."""
        user = self.get_user(user_id)
        temp_password = secrets.token_urlsafe(TEMP_PASSWORD_BYTES)
        now = self.clock()
        user.password_hash = hash_password(temp_password)
        self.sessions.revoke_all_for_user(user.id, now)
        self.events.add(
            event_type="PASSWORD_RESET",
            occurred_at=now,
            actor_user_id=actor.id,
            target_user_id=user.id,
        )
        self.session.commit()
        return temp_password

    def force_logout(self, *, actor: User, user_id: str) -> int:
        """Revoke every live session for a staff account and audit the action."""
        user = self.get_user(user_id)
        now = self.clock()
        revoked = self.sessions.revoke_all_for_user(user.id, now)
        self.events.add(
            event_type="SESSIONS_REVOKED",
            occurred_at=now,
            actor_user_id=actor.id,
            target_user_id=user.id,
            detail=f"count={revoked}",
        )
        self.session.commit()
        return revoked

    def active_session_count(self, user_id: str) -> int:
        """Count live sessions for the users table."""
        now = self.clock()
        return sum(
            1
            for record in self.sessions.list_for_user(user_id)
            if record.revoked_at is None and record.expires_at > now
        )

    def active_session_counts(self, user_ids: list[str]) -> dict[str, int]:
        """Count live sessions for a page of users without one query per row."""
        return self.sessions.count_active_by_user(self.clock(), user_ids)


def serialize_user(user: User, *, active_sessions: int = 0) -> dict[str, Any]:
    """Project a user without password hashes or provider subjects."""
    return {
        "id": user.id,
        "username": user.username,
        "email": user.email,
        "role": user.role,
        "doctor_id": user.doctor_id,
        "is_active": user.is_active,
        "created_at": user.created_at,
        "last_login_at": user.last_login_at,
        "active_sessions": active_sessions,
    }
