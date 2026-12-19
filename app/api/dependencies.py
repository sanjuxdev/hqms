"""FastAPI dependencies for services, sessions, CSRF, and RBAC."""

from __future__ import annotations

import hmac
from collections.abc import Callable, Generator
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.errors import Forbidden, Unauthenticated
from app.models import User, UserSession
from app.services.analytics_service import AnalyticsService
from app.services.auth_service import AuthService
from app.services.queue_service import QueueService
from app.services.settings_service import SettingsService
from app.services.simulation_service import (
    SimulationManager,
)
from app.services.simulation_service import (
    get_simulation_manager as _get_simulation_manager,
)
from app.services.user_service import UserService

SESSION_COOKIE = "hqms_session"
CSRF_COOKIE = "hqms_csrf"
CSRF_HEADER = "x-csrf-token"
MUTATING_METHODS = {"POST", "PUT", "PATCH", "DELETE"}


@dataclass
class AuthContext:
    """Authenticated request principal and its server-side session record."""

    user: User
    session: UserSession
    auth: AuthService


def get_auth_service(
    db: Annotated[Session, Depends(get_db)],
) -> Generator[AuthService, None, None]:
    """Construct an auth service bound to the request database session."""
    yield AuthService(db)


def get_service(
    db: Annotated[Session, Depends(get_db)],
) -> Generator[QueueService, None, None]:
    """Construct a queue service using runtime settings for thresholds."""
    grace, aging = SettingsService(db).queue_thresholds()
    yield QueueService(db, grace_minutes=grace, aging_minutes=aging)


def get_analytics_service(
    db: Annotated[Session, Depends(get_db)],
) -> Generator[AnalyticsService, None, None]:
    """Construct an analytics service bound to the request-scoped database session."""
    yield AnalyticsService(db)


def get_user_service(
    db: Annotated[Session, Depends(get_db)],
) -> Generator[UserService, None, None]:
    """Construct a staff administration service."""
    yield UserService(db)


def get_settings_service(
    db: Annotated[Session, Depends(get_db)],
) -> Generator[SettingsService, None, None]:
    """Construct a runtime settings service."""
    yield SettingsService(db)


def get_simulation_manager() -> SimulationManager:
    """Return the process-wide simulation manager singleton."""
    return _get_simulation_manager()


def get_auth_context(
    request: Request,
    auth: Annotated[AuthService, Depends(get_auth_service)],
) -> AuthContext:
    """Resolve the session cookie and enforce CSRF on mutating requests."""
    token = request.cookies.get(SESSION_COOKIE)
    user, record = auth.authenticate(token)
    if request.method.upper() in MUTATING_METHODS:
        auth.verify_csrf(record, request.headers.get(CSRF_HEADER))
    return AuthContext(user=user, session=record, auth=auth)


def get_optional_auth(
    request: Request,
    auth: Annotated[AuthService, Depends(get_auth_service)],
) -> AuthContext | None:
    """Return a valid session when a cookie is present; otherwise None."""
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        return None
    user, record = auth.authenticate(token)
    if request.method.upper() in MUTATING_METHODS:
        auth.verify_csrf(record, request.headers.get(CSRF_HEADER))
    return AuthContext(user=user, session=record, auth=auth)


def get_current_user(
    context: Annotated[AuthContext, Depends(get_auth_context)],
) -> User:
    """Return the authenticated staff user."""
    return context.user


def get_current_context(
    context: Annotated[AuthContext, Depends(get_auth_context)],
) -> AuthContext:
    """Return the full authenticated request context."""
    return context


def require_roles(*roles: str) -> Callable[[AuthContext], User]:
    """Build a dependency that allows only the listed roles."""

    allowed = set(roles)

    def dependency(
        context: Annotated[AuthContext, Depends(get_auth_context)],
    ) -> User:
        if context.user.role not in allowed:
            raise Forbidden("Your role cannot perform this action")
        return context.user

    return dependency


def require_patient_registration(
    request: Request,
    auth: Annotated[AuthService, Depends(get_auth_service)],
    context: Annotated[AuthContext | None, Depends(get_optional_auth)],
) -> User | None:
    """Allow staff registration or a valid kiosk key; keep open when no key is set."""
    if context is not None:
        if context.user.role not in {"ADMIN", "RECEPTIONIST"}:
            raise Forbidden("Your role cannot register patients")
        return context.user
    supplied = request.headers.get("x-kiosk-key")
    if settings.kiosk_key:
        if not supplied or not hmac.compare_digest(supplied, settings.kiosk_key):
            raise Unauthenticated("A valid kiosk key or reception session is required")
        return None
    if supplied:
        # A key was sent but the server has no configured kiosk key: reject clearly.
        raise Unauthenticated("Kiosk key authentication is not configured")
    return None


CurrentUser = Annotated[User, Depends(get_current_user)]
AuthDep = Annotated[AuthContext, Depends(get_auth_context)]
AdminUser = Annotated[User, Depends(require_roles("ADMIN"))]
AnyStaff = Annotated[User, Depends(require_roles("ADMIN", "RECEPTIONIST", "DOCTOR", "VIEWER"))]
AnalyticsUser = Annotated[User, Depends(require_roles("ADMIN", "VIEWER"))]
HistoryUser = Annotated[
    User, Depends(require_roles("ADMIN", "RECEPTIONIST", "VIEWER"))
]
ReceptionOrAdmin = Annotated[User, Depends(require_roles("ADMIN", "RECEPTIONIST"))]
DoctorOrAdmin = Annotated[User, Depends(require_roles("ADMIN", "DOCTOR"))]
