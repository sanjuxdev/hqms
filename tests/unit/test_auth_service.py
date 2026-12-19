"""Unit tests for authentication, session, CSRF, and password rules."""

from datetime import timedelta

import pytest
from sqlalchemy.orm import Session

from app.errors import Conflict, InvalidCredentials, InvalidInput, RateLimited, Unauthenticated
from app.models import AuthEvent
from app.repositories import UserSessionRepository
from app.services.auth_service import (
    ROLE_PERMISSIONS,
    AuthService,
    LoginRateLimiter,
    check_password_policy,
    ensure_admin_count_after_change,
    hash_password,
    hash_token,
    verify_password,
)
from app.services.user_service import UserService
from tests.auth_util import TEST_PASSWORD, ensure_user


def test_password_hash_and_verify_are_not_plaintext() -> None:
    """Argon2 hashes verify the password but never contain it."""
    digest = hash_password("correct-horse-battery")
    assert "correct-horse-battery" not in digest
    assert verify_password(digest, "correct-horse-battery") is True
    assert verify_password(digest, "wrong-password") is False
    assert verify_password(None, "anything") is False


def test_password_policy_rejects_short_or_blank() -> None:
    """Passwords shorter than eight characters or blank are rejected."""
    with pytest.raises(InvalidInput):
        check_password_policy("short")
    with pytest.raises(InvalidInput):
        check_password_policy("        ")


def test_login_issues_hashed_session_and_csrf_tokens(session: Session, clock) -> None:
    """Successful local login stores only token hashes and audits the sign-in."""
    user = ensure_user(session, role="ADMIN")
    auth = AuthService(session, clock=clock)
    issued = auth.login_local(user.username, TEST_PASSWORD)
    assert issued.user.id == user.id
    record = auth.sessions.get_by_token_hash(hash_token(issued.token))
    assert record is not None
    assert record.csrf_hash == hash_token(issued.csrf_token)
    assert issued.token not in (record.token_hash, record.csrf_hash)
    auth.verify_csrf(record, issued.csrf_token)
    assert session.query(AuthEvent).filter_by(event_type="LOGIN_SUCCESS").count() == 1


def test_csrf_mismatch_is_forbidden(session: Session, clock) -> None:
    """CSRF comparison rejects missing and wrong tokens."""
    from app.errors import Forbidden

    user = ensure_user(session, role="ADMIN")
    auth = AuthService(session, clock=clock)
    issued = auth.login_local(user.username, TEST_PASSWORD)
    record = auth.sessions.get_by_token_hash(hash_token(issued.token))
    with pytest.raises(Forbidden):
        auth.verify_csrf(record, "wrong")
    with pytest.raises(Forbidden):
        auth.verify_csrf(record, None)


def test_wrong_password_audits_failure(session: Session, clock) -> None:
    """A failed sign-in raises the same error as unknown accounts and is audited."""
    user = ensure_user(session, role="ADMIN")
    auth = AuthService(session, clock=clock)
    with pytest.raises(InvalidCredentials):
        auth.login_local(user.username, "wrong-password")
    failures = session.query(AuthEvent).filter_by(event_type="LOGIN_FAILED").all()
    assert len(failures) == 1
    assert failures[0].actor_user_id == user.id


def test_session_expiry_revokes_and_blocks(session: Session, clock) -> None:
    """Expired sessions cannot authenticate and are marked revoked."""
    user = ensure_user(session, role="ADMIN")
    auth = AuthService(session, clock=clock, session_ttl_days=1)
    issued = auth.login_local(user.username, TEST_PASSWORD)
    clock.now += timedelta(days=2)
    with pytest.raises(Unauthenticated):
        auth.authenticate(issued.token)
    record = auth.sessions.get_by_token_hash(hash_token(issued.token))
    assert record.revoked_at is not None


def test_logout_revokes_current_session(session: Session, clock) -> None:
    """Logout revokes the session and appends an audit event."""
    user = ensure_user(session, role="ADMIN")
    auth = AuthService(session, clock=clock)
    issued = auth.login_local(user.username, TEST_PASSWORD)
    _user, record = auth.authenticate(issued.token)
    auth.logout(record)
    with pytest.raises(Unauthenticated):
        auth.authenticate(issued.token)
    assert session.query(AuthEvent).filter_by(event_type="LOGOUT").count() == 1


def test_rate_limit_blocks_repeated_failures(session: Session, clock) -> None:
    """The limiter raises after the configured number of failures in the window."""
    user = ensure_user(session, role="ADMIN")
    auth = AuthService(
        session,
        clock=clock,
        rate_limiter=LoginRateLimiter(limit=2, window_seconds=60),
    )
    for _ in range(2):
        with pytest.raises(InvalidCredentials):
            auth.login_local(user.username, "bad-password")
    with pytest.raises(RateLimited):
        auth.login_local(user.username, TEST_PASSWORD)


def test_change_password_revokes_other_sessions(session: Session, clock) -> None:
    """Password rotation keeps the current session and revokes every other one."""
    user = ensure_user(session, role="ADMIN")
    auth = AuthService(session, clock=clock)
    first = auth.login_local(user.username, TEST_PASSWORD)
    second = auth.login_local(user.username, TEST_PASSWORD)
    _user, current = auth.authenticate(first.token)
    auth.change_password(
        user=user,
        current_password=TEST_PASSWORD,
        new_password="new-pass-5678",
        current_session_id=current.id,
    )
    assert auth.authenticate(first.token)[0].id == user.id
    with pytest.raises(Unauthenticated):
        auth.authenticate(second.token)
    with pytest.raises(InvalidCredentials):
        auth.login_local(user.username, TEST_PASSWORD)
    assert auth.login_local(user.username, "new-pass-5678").user.id == user.id


def test_last_active_admin_guard() -> None:
    """The final active admin cannot be demoted or disabled."""
    with pytest.raises(Conflict):
        ensure_admin_count_after_change(
            target_role="ADMIN",
            target_active=True,
            new_role="VIEWER",
            new_active=True,
            active_admin_count=1,
        )
    ensure_admin_count_after_change(
        target_role="ADMIN",
        target_active=True,
        new_role="VIEWER",
        new_active=True,
        active_admin_count=2,
    )


def test_user_service_blocks_last_admin_demotion(session: Session, clock) -> None:
    """The service-level guard applies the same last-admin rule."""
    admin = ensure_user(session, role="ADMIN")
    service = UserService(session, clock=clock)
    with pytest.raises(Conflict):
        service.update_user(actor=admin, user_id=admin.id, role="VIEWER")


def test_viewer_has_no_mutation_capability() -> None:
    """Server capability matrix keeps viewers read-only."""
    assert "analytics:read" in ROLE_PERMISSIONS["VIEWER"]
    assert "queue:register" not in ROLE_PERMISSIONS["VIEWER"]
    assert "queue:transition" not in ROLE_PERMISSIONS["VIEWER"]
    assert "users:manage" not in ROLE_PERMISSIONS["RECEPTIONIST"]


def test_session_counts_batch_live_sessions(session: Session, clock) -> None:
    """Grouped session counts skip revoked and expired rows without N+1 queries."""
    first = ensure_user(session, role="ADMIN", username="admin-one")
    second = ensure_user(session, role="VIEWER", username="viewer-two")
    auth = AuthService(session, clock=clock)
    auth.login_local(first.username, TEST_PASSWORD)
    auth.login_local(first.username, TEST_PASSWORD)
    auth.login_local(second.username, TEST_PASSWORD)

    repo = UserSessionRepository(session)
    counts = repo.count_active_by_user(clock(), [first.id, second.id])
    assert counts == {first.id: 2, second.id: 1}
    assert repo.count_active_by_user(clock(), []) == {}

    clock.advance(days=31)
    assert repo.count_active_by_user(clock(), [first.id, second.id]) == {}

