"""Admin-only staff account and role management endpoints."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response

from app.api.dependencies import AdminUser, get_user_service
from app.schemas import (
    TempPasswordOut,
    UserCreate,
    UserOut,
    UserPageOut,
    UserUpdate,
)
from app.services.doctor_directory import resolve_user_avatar
from app.services.user_service import UserService, serialize_user

router = APIRouter(prefix="/api/users", tags=["users"])


def _user_out(service: UserService, user: object, counts: dict[str, int]) -> UserOut:
    payload = serialize_user(
        user,  # type: ignore[arg-type]
        active_sessions=counts.get(user.id, 0),  # type: ignore[attr-defined]
    )
    payload["avatar_url"] = resolve_user_avatar(
        str(payload["role"]),
        payload.get("doctor_id"),  # type: ignore[arg-type]
        str(payload["username"]),
    )
    return UserOut(**payload)


@router.get("", response_model=UserPageOut)
def list_users(
    service: Annotated[UserService, Depends(get_user_service)],
    _actor: AdminUser,
    role: Annotated[str | None, Query(max_length=16)] = None,
    is_active: Annotated[bool | None, Query()] = None,
    search: Annotated[str | None, Query(max_length=64)] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> UserPageOut:
    """List staff accounts with role, status, search, and pagination."""
    users, total = service.list_users(
        role=role, is_active=is_active, search=search, limit=limit, offset=offset
    )
    counts = service.active_session_counts([user.id for user in users])
    return UserPageOut(
        items=[_user_out(service, user, counts) for user in users],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.post("", response_model=TempPasswordOut, status_code=201)
def create_user(
    body: UserCreate,
    actor: AdminUser,
    service: Annotated[UserService, Depends(get_user_service)],
) -> TempPasswordOut:
    """Create a staff account; returns a one-time temp password in local mode."""
    _user, temp_password = service.create_user(
        actor=actor,
        username=body.username,
        email=body.email,
        role=body.role,
        doctor_id=body.doctor_id,
        password=body.password,
        is_active=body.is_active,
    )
    return TempPasswordOut(temp_password=temp_password or "")


@router.patch("/{user_id}", response_model=UserOut)
def update_user(
    user_id: str,
    body: UserUpdate,
    actor: AdminUser,
    service: Annotated[UserService, Depends(get_user_service)],
) -> UserOut:
    """Change role, doctor link, email, or active state with last-admin safety."""
    user = service.update_user(
        actor=actor,
        user_id=user_id,
        role=body.role,
        email=body.email,
        doctor_id=body.doctor_id,
        is_active=body.is_active,
    )
    return _user_out(service, user, service.active_session_counts([user.id]))


@router.post("/{user_id}/reset-password", response_model=TempPasswordOut)
def reset_password(
    user_id: str,
    actor: AdminUser,
    service: Annotated[UserService, Depends(get_user_service)],
) -> TempPasswordOut:
    """Issue a one-time local password and revoke the user's sessions."""
    return TempPasswordOut(temp_password=service.reset_password(actor=actor, user_id=user_id))


@router.delete("/{user_id}/sessions", status_code=204)
def force_logout(
    user_id: str,
    actor: AdminUser,
    service: Annotated[UserService, Depends(get_user_service)],
) -> Response:
    """Force sign-out by revoking every live session for a staff account."""
    service.force_logout(actor=actor, user_id=user_id)
    return Response(status_code=204)
