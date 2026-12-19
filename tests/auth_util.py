"""Shared staff authentication helpers for integration tests."""

from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import User
from app.repositories import UserRepository
from app.services.auth_service import hash_password
from app.services.queue_service import utcnow

TEST_PASSWORD = "test-pass-1234"


def ensure_user(
    session: Session,
    *,
    role: str = "ADMIN",
    doctor_id: int | None = None,
    username: str | None = None,
) -> User:
    """Create or return a synthetic staff account for a role."""
    handle = username or f"{role.lower()}-test"
    repo = UserRepository(session)
    existing = repo.get_by_username(handle)
    if existing is not None:
        return existing
    user = repo.add(
        username=handle,
        email=f"{handle}@hqms.test",
        password_hash=hash_password(TEST_PASSWORD),
        role=role,
        doctor_id=doctor_id,
        now=utcnow(),
    )
    session.commit()
    return user


def authenticate_client(
    client: TestClient,
    session: Session,
    *,
    role: str = "ADMIN",
    doctor_id: int | None = None,
    username: str | None = None,
) -> User:
    """Sign a test client in and install the CSRF header for mutations."""
    user = ensure_user(
        session, role=role, doctor_id=doctor_id, username=username
    )
    response = client.post(
        "/api/auth/login",
        json={"username": user.username, "password": TEST_PASSWORD},
    )
    assert response.status_code == 200, response.text
    csrf = client.cookies.get("hqms_csrf")
    assert csrf
    client.headers["X-CSRF-Token"] = csrf
    return user
