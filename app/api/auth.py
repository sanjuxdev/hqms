"""Authentication, session, and auth-audit HTTP endpoints."""

from __future__ import annotations

import base64
import hashlib
import secrets
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session

from app.api.dependencies import (
    CSRF_COOKIE,
    SESSION_COOKIE,
    AnalyticsUser,
    AuthDep,
    get_auth_service,
)
from app.config import settings
from app.database import get_db
from app.errors import InvalidCredentials, InvalidInput
from app.models import User
from app.repositories import AuthEventRepository
from app.schemas import (
    AuthEventOut,
    AuthEventPageOut,
    AuthUserOut,
    ChangePasswordRequest,
    DemoAccountOut,
    DemoAccountsOut,
    LoginRequest,
    PatientRegisterRequest,
    SessionOut,
)
from app.services.auth_service import (
    ROLE_PERMISSIONS,
    AuthService,
    IssuedSession,
)
from app.services.doctor_directory import resolve_user_avatar
from app.services.supabase_auth import SupabaseAuthAdapter

router = APIRouter(prefix="/api/auth", tags=["auth"])
OAUTH_STATE_COOKIE = "hqms_oauth_state"
OAUTH_VERIFIER_COOKIE = "hqms_oauth_verifier"


def _pkce_challenge(verifier: str) -> str:
    """Return the S256 PKCE challenge for a verifier."""
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def _set_session_cookies(response: Response, issued: IssuedSession) -> None:
    max_age = settings.session_ttl_days * 86400
    response.set_cookie(
        SESSION_COOKIE,
        issued.token,
        max_age=max_age,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )
    response.set_cookie(
        CSRF_COOKIE,
        issued.csrf_token,
        max_age=max_age,
        httponly=False,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )


def _clear_session_cookies(response: Response) -> None:
    for name, httponly in ((SESSION_COOKIE, True), (CSRF_COOKIE, False)):
        response.delete_cookie(
            name,
            path="/",
            secure=settings.cookie_secure,
            httponly=httponly,
            samesite="lax",
        )


def _auth_user(user: User) -> AuthUserOut:
    return AuthUserOut(
        id=user.id,
        username=user.username,
        email=user.email,
        role=user.role,
        doctor_id=user.doctor_id,
        is_active=user.is_active,
        permissions=list(ROLE_PERMISSIONS.get(user.role, ())),
        avatar_url=resolve_user_avatar(user.role, user.doctor_id, user.username),
    )


@router.post("/login", response_model=AuthUserOut)
def login(
    body: LoginRequest,
    response: Response,
    auth: Annotated[AuthService, Depends(get_auth_service)],
) -> AuthUserOut:
    """Sign in as staff or patient and set opaque session cookies."""
    if settings.auth_mode == "supabase":
        if not body.email:
            raise InvalidInput("Email is required in Supabase auth mode")
        issued = auth.login_supabase(body.email.strip(), body.password)
    else:
        identifier = body.email or body.username or ""
        issued = auth.login_local(identifier.strip(), body.password)
    _set_session_cookies(response, issued)
    return _auth_user(issued.user)


@router.post("/register", response_model=AuthUserOut)
def register_patient(
    body: PatientRegisterRequest,
    response: Response,
    auth: Annotated[AuthService, Depends(get_auth_service)],
) -> AuthUserOut:
    """Create a patient account on the welcome page and sign it in immediately."""
    issued = auth.register_patient(body.username, body.password)
    _set_session_cookies(response, issued)
    return _auth_user(issued.user)


DEMO_ACCOUNT_CATALOGUE: tuple[tuple[str, str, str, str], ...] = (
    ("admin", "ADMIN", "Administrator", "Queue, staff, users, analytics, settings"),
    ("reception", "RECEPTIONIST", "Reception", "Register and cancel tickets, run the live queue"),
    ("doctor1", "DOCTOR", "Doctor", "Own console: call, start, and complete patients"),
    ("viewer", "VIEWER", "Viewer", "Read-only analytics and audit trail"),
)


@router.get("/demo-accounts", response_model=DemoAccountsOut)
def list_demo_accounts(
    db: Annotated[Session, Depends(get_db)],
) -> DemoAccountsOut:
    """Offer one-click demo sign-ins only while the server runs with HQMS_DEV=1."""
    if not settings.dev_enabled:
        return DemoAccountsOut(enabled=False, password="", accounts=[])
    usernames = [entry[0] for entry in DEMO_ACCOUNT_CATALOGUE]
    active = {
        row.username
        for row in db.query(User).filter(User.username.in_(usernames), User.is_active.is_(True))
    }
    accounts = [
        DemoAccountOut(username=username, role=role, label=label, description=description)
        for username, role, label, description in DEMO_ACCOUNT_CATALOGUE
        if username in active
    ]
    if not accounts:
        return DemoAccountsOut(enabled=False, password="", accounts=[])
    return DemoAccountsOut(enabled=True, password=settings.demo_password, accounts=accounts)


@router.post("/logout", status_code=204)
def logout(
    response: Response,
    context: AuthDep,
) -> Response:
    """Revoke the current session and clear both cookies."""
    context.auth.logout(context.session)
    _clear_session_cookies(response)
    response.status_code = 204
    return response


@router.get("/me", response_model=AuthUserOut)
def me(context: AuthDep) -> AuthUserOut:
    """Return the signed-in user's profile, role, and capabilities."""
    return _auth_user(context.user)


@router.post("/change-password", status_code=204)
def change_password(
    body: ChangePasswordRequest,
    response: Response,
    context: AuthDep,
) -> Response:
    """Rotate the local password and revoke every other session."""
    if settings.auth_mode == "supabase":
        raise InvalidInput("Password changes are managed in Supabase in this mode")
    context.auth.change_password(
        user=context.user,
        current_password=body.current_password,
        new_password=body.new_password,
        current_session_id=context.session.id,
    )
    response.status_code = 204
    return response


@router.get("/sessions", response_model=list[SessionOut])
def list_sessions(
    context: AuthDep,
) -> list[SessionOut]:
    """List the current user's live sessions."""
    records = context.auth.list_sessions(context.user.id)
    return [
        SessionOut(
            id=record.id,
            created_at=record.created_at,
            last_seen_at=record.last_seen_at,
            expires_at=record.expires_at,
            current=record.id == context.session.id,
        )
        for record in records
    ]


@router.delete("/sessions/{session_id}", status_code=204)
def revoke_session(
    session_id: str,
    context: AuthDep,
    auth: Annotated[AuthService, Depends(get_auth_service)],
) -> Response:
    """Revoke one of the current user's sessions."""
    auth.revoke_session(user_id=context.user.id, session_id=session_id, actor=context.user)
    response = Response(status_code=204)
    if session_id == context.session.id:
        _clear_session_cookies(response)
    return response


@router.get("/events", response_model=AuthEventPageOut)
def list_auth_events(
    _user: AnalyticsUser,
    db: Annotated[Session, Depends(get_db)],
    event_type: Annotated[str | None, Query(max_length=32)] = None,
    actor_user_id: Annotated[str | None, Query(max_length=36)] = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> AuthEventPageOut:
    """Return a paginated append-only authentication audit trail."""
    repo = AuthEventRepository(db)
    rows, total = repo.list(
        event_type=event_type,
        actor_user_id=actor_user_id,
        limit=limit,
        offset=offset,
    )
    return AuthEventPageOut(
        items=[
            AuthEventOut(
                id=row.id,
                event_type=row.event_type,
                actor_user_id=row.actor_user_id,
                target_user_id=row.target_user_id,
                detail=row.detail,
                occurred_at=row.occurred_at,
            )
            for row in rows
        ],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/oauth/start")
def oauth_start(request: Request) -> RedirectResponse:
    """Start server-mediated Google OAuth; no Supabase key reaches the browser."""
    adapter = SupabaseAuthAdapter()
    state = secrets.token_urlsafe(24)
    verifier = secrets.token_urlsafe(48)
    redirect_to = str(request.url_for("oauth_callback"))
    target = adapter.authorize_url(
        redirect_to=redirect_to,
        state=state,
        code_challenge=_pkce_challenge(verifier),
    )
    response = RedirectResponse(target, status_code=302)
    response.set_cookie(
        OAUTH_STATE_COOKIE,
        state,
        max_age=600,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/api/auth/oauth",
    )
    response.set_cookie(
        OAUTH_VERIFIER_COOKIE,
        verifier,
        max_age=600,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/api/auth/oauth",
    )
    return response


@router.get("/oauth/callback", name="oauth_callback")
def oauth_callback(
    request: Request,
    auth: Annotated[AuthService, Depends(get_auth_service)],
    code: Annotated[str | None, Query()] = None,
    state: Annotated[str | None, Query()] = None,
) -> RedirectResponse:
    """Complete OAuth on the server, issue our cookie, and redirect to the SPA."""
    expected_state = request.cookies.get(OAUTH_STATE_COOKIE)
    verifier = request.cookies.get(OAUTH_VERIFIER_COOKIE)
    if (
        not code
        or not state
        or not expected_state
        or not secrets.compare_digest(state, expected_state)
    ):
        raise InvalidCredentials("OAuth state check failed")
    adapter = SupabaseAuthAdapter()
    identity = adapter.exchange_code(code, code_verifier=verifier)
    issued = auth.login_identity(identity.subject, identity.email, source="google")
    response = RedirectResponse("/", status_code=302)
    _set_session_cookies(response, issued)
    response.delete_cookie(OAUTH_STATE_COOKIE, path="/api/auth/oauth")
    response.delete_cookie(OAUTH_VERIFIER_COOKIE, path="/api/auth/oauth")
    return response
