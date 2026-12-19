"""HTTP integration tests for auth, RBAC, users, settings, and audit endpoints."""

from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.main import app
from app.models import AuthEvent, User
from app.repositories import UserRepository
from tests.auth_util import TEST_PASSWORD, authenticate_client, ensure_user


@pytest.fixture
def anon(session: Session, doctors: list[object]) -> Generator[TestClient, None, None]:
    """Bind the app to the isolated session with seeded doctors."""
    del doctors

    def override_get_db() -> Generator[Session, None, None]:
        yield session

    app.dependency_overrides[get_db] = override_get_db
    client = TestClient(app)
    try:
        yield client
    finally:
        client.close()
        app.dependency_overrides.pop(get_db, None)


def _login(client: TestClient, session: Session, **kwargs) -> User:
    return authenticate_client(client, session, **kwargs)


def test_login_me_logout_cookie_lifecycle(anon: TestClient, session: Session) -> None:
    """Login sets HttpOnly session + readable CSRF cookies; logout clears them."""
    user = ensure_user(session, role="ADMIN")
    response = anon.post(
        "/api/auth/login", json={"username": user.username, "password": TEST_PASSWORD}
    )
    assert response.status_code == 200
    assert response.json()["role"] == "ADMIN"
    set_cookie = response.headers.get_list("set-cookie")
    session_cookie = next(item for item in set_cookie if item.startswith("hqms_session="))
    csrf_cookie = next(item for item in set_cookie if item.startswith("hqms_csrf="))
    assert "httponly" in session_cookie.lower()
    assert "httponly" not in csrf_cookie.lower()
    assert "samesite=lax" in session_cookie.lower()
    anon.headers["X-CSRF-Token"] = anon.cookies.get("hqms_csrf")
    me = anon.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["username"] == user.username
    assert "queue:read" in me.json()["permissions"]
    logout = anon.post("/api/auth/logout")
    assert logout.status_code == 204
    assert anon.get("/api/auth/me").status_code == 401


def test_bad_credentials_return_401_and_audit(anon: TestClient, session: Session) -> None:
    """Wrong passwords and unknown accounts fail uniformly and are audited."""
    user = ensure_user(session, role="ADMIN")
    wrong = anon.post(
        "/api/auth/login", json={"username": user.username, "password": "wrong-password"}
    )
    unknown = anon.post(
        "/api/auth/login", json={"username": "nobody", "password": "wrong-password"}
    )
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json()["error"]["code"] == "INVALID_CREDENTIALS"
    assert unknown.json()["error"]["code"] == "INVALID_CREDENTIALS"
    assert session.query(AuthEvent).filter_by(event_type="LOGIN_FAILED").count() == 2


def test_missing_csrf_header_blocks_mutation(anon: TestClient, session: Session) -> None:
    """Authenticated mutations without the CSRF header are rejected."""
    ensure_user(session, role="ADMIN")
    anon.post("/api/auth/login", json={"username": "admin-test", "password": TEST_PASSWORD})
    response = anon.post("/api/patients", json={"triage_level": 3})
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "FORBIDDEN"


def test_role_matrix_on_queue_endpoints(anon: TestClient, session: Session) -> None:
    """Reception cannot call next; doctors cannot register; viewers stay read-only."""
    admin = _login(anon, session, role="ADMIN")
    reception_client = TestClient(app)
    _login(reception_client, session, role="RECEPTIONIST")
    doctor_client = TestClient(app)
    _login(doctor_client, session, role="DOCTOR", doctor_id=1, username="doctor-matrix")
    viewer_client = TestClient(app)
    _login(viewer_client, session, role="VIEWER")

    # Admin registers one waiting ticket.
    registered = anon.post("/api/patients", json={"triage_level": 3})
    assert registered.status_code == 201
    assert admin.role == "ADMIN"

    assert reception_client.post(
        "/api/queue/call-next", json={"doctor_id": 1}
    ).status_code == 403
    assert doctor_client.post("/api/patients", json={"triage_level": 3}).status_code == 403
    assert doctor_client.get("/api/stats/summary").status_code == 403
    assert reception_client.get("/api/stats/summary").status_code == 403
    assert viewer_client.get("/api/stats/summary").status_code == 200
    assert viewer_client.post("/api/patients", json={"triage_level": 3}).status_code == 403
    assert viewer_client.post("/api/queue/call-next", json={"doctor_id": 1}).status_code == 403
    assert reception_client.get("/api/queue").status_code == 200
    assert viewer_client.get("/api/events").status_code == 200
    assert reception_client.get("/api/events").status_code == 403
    for client in (reception_client, doctor_client, viewer_client):
        client.close()


def test_doctor_scoping_is_enforced_server_side(anon: TestClient, session: Session) -> None:
    """Doctors can only call for and transition their own linked room's entries."""
    admin_client = TestClient(app)
    admin_client.cookies = anon.cookies
    _login(admin_client, session, role="ADMIN")
    doctor1_client = TestClient(app)
    _login(doctor1_client, session, role="DOCTOR", doctor_id=1, username="doctor-one")
    doctor2_client = TestClient(app)
    _login(doctor2_client, session, role="DOCTOR", doctor_id=2, username="doctor-two")

    assert admin_client.post("/api/patients", json={"triage_level": 3}).status_code == 201
    cross_call = doctor1_client.post("/api/queue/call-next", json={"doctor_id": 2})
    assert cross_call.status_code == 403
    own_call = doctor1_client.post("/api/queue/call-next", json={"doctor_id": 1})
    assert own_call.status_code == 200
    entry_id = own_call.json()["id"]
    assert doctor2_client.post(f"/api/queue/{entry_id}/start").status_code == 403
    assert doctor1_client.post(f"/api/queue/{entry_id}/start").status_code == 200
    assert doctor2_client.post(f"/api/queue/{entry_id}/complete").status_code == 403
    assert doctor1_client.post(f"/api/queue/{entry_id}/complete").status_code == 200
    for client in (admin_client, doctor1_client, doctor2_client):
        client.close()


def test_users_admin_crud_and_safety(anon: TestClient, session: Session) -> None:
    """Admins create/list/update users; last-admin demotion is blocked; others get 403."""
    admin = _login(anon, session, role="ADMIN")
    reception_client = TestClient(app)
    _login(reception_client, session, role="RECEPTIONIST")
    assert reception_client.get("/api/users").status_code == 403

    created = anon.post(
        "/api/users",
        json={"username": "new.viewer", "email": "viewer@hqms.test", "role": "VIEWER"},
    )
    assert created.status_code == 201
    temp_password = created.json()["temp_password"]
    assert len(temp_password) >= 8
    new_client = TestClient(app)
    login = new_client.post(
        "/api/auth/login", json={"username": "new.viewer", "password": temp_password}
    )
    assert login.status_code == 200
    assert login.json()["role"] == "VIEWER"

    listing = anon.get("/api/users")
    assert listing.status_code == 200
    assert listing.json()["total"] == 3
    assert all("password_hash" not in item for item in listing.json()["items"])

    self_demote = anon.patch(f"/api/users/{admin.id}", json={"role": "VIEWER"})
    assert self_demote.status_code == 409
    assert self_demote.json()["error"]["code"] == "CONFLICT"

    viewer_id = next(
        item["id"] for item in listing.json()["items"] if item["username"] == "new.viewer"
    )
    disabled = anon.patch(f"/api/users/{viewer_id}", json={"is_active": False})
    assert disabled.status_code == 200
    assert disabled.json()["is_active"] is False
    assert new_client.get("/api/auth/me").status_code == 401
    relogin = new_client.post(
        "/api/auth/login",
        json={"username": "new.viewer", "password": temp_password},
    )
    assert relogin.status_code == 401

    reset = anon.post(f"/api/users/{viewer_id}/reset-password")
    assert reset.status_code == 200
    assert reset.json()["temp_password"] != temp_password
    force = anon.delete(f"/api/users/{viewer_id}/sessions")
    assert force.status_code == 204
    assert admin.role == "ADMIN"
    # Session list endpoint returns the current session id without hashes.
    sessions = anon.get("/api/auth/sessions")
    assert sessions.status_code == 200
    expected_keys = {"id", "created_at", "last_seen_at", "expires_at", "current"}
    assert all(set(item) == expected_keys for item in sessions.json())
    reception_client.close()
    new_client.close()


def test_settings_and_doctor_admin(anon: TestClient, session: Session) -> None:
    """Settings and doctor CRUD are admin-only and audited."""
    _login(anon, session, role="ADMIN")
    reception = TestClient(app)
    _login(reception, session, role="RECEPTIONIST")
    assert reception.get("/api/settings").status_code == 403

    current = anon.get("/api/settings")
    assert current.status_code == 200
    assert current.json()["grace_minutes"] == settings.grace_minutes
    updated = anon.put(
        "/api/settings",
        json={"aging_minutes": 15, "display_message": "Please listen carefully."},
    )
    assert updated.status_code == 200
    assert updated.json()["aging_minutes"] == 15
    assert updated.json()["display_message"] == "Please listen carefully."
    public_client = TestClient(app)
    try:
        public_settings = public_client.get("/api/settings/public")
        assert public_settings.status_code == 200
        assert public_settings.json() == {
            "clinic_name": current.json()["clinic_name"],
            "display_message": "Please listen carefully.",
            "display_chime": current.json()["display_chime"],
        }
    finally:
        public_client.close()
    invalid = anon.put("/api/settings", json={"aging_minutes": -1})
    assert invalid.status_code == 400
    assert invalid.json()["error"]["code"] == "VALIDATION_ERROR"

    created = anon.post("/api/doctors", json={"name": "Room 7"})
    assert created.status_code == 201
    doctor_id = created.json()["id"]
    renamed = anon.patch(f"/api/doctors/{doctor_id}", json={"name": "Room 7A"})
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Room 7A"
    assert anon.patch(f"/api/doctors/{doctor_id}", json={"is_active": False}).status_code == 200
    audit_types = {row.event_type for row in session.query(AuthEvent).all()}
    assert {"SETTINGS_UPDATED", "DOCTOR_CREATED", "DOCTOR_UPDATED"} <= audit_types
    reception.close()


def test_kiosk_key_protects_anonymous_registration(
    anon: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """When HQMS_KIOSK_KEY is set, only a matching key or staff session may register."""
    monkeypatch.setattr(settings, "kiosk_key", "super-secret-kiosk")
    missing = anon.post("/api/patients", json={"triage_level": 3})
    wrong = anon.post(
        "/api/patients", json={"triage_level": 3}, headers={"X-Kiosk-Key": "nope"}
    )
    good = anon.post(
        "/api/patients",
        json={"triage_level": 3},
        headers={"X-Kiosk-Key": "super-secret-kiosk"},
    )
    assert missing.status_code == 401
    assert wrong.status_code == 401
    assert good.status_code == 201


def test_queue_history_and_audit_pagination(anon: TestClient, session: Session) -> None:
    """History and audit envelopes expose total/page fields and filter correctly."""
    admin = _login(anon, session, role="ADMIN")
    created = []
    for _ in range(3):
        response = anon.post("/api/patients", json={"triage_level": 2})
        created.append(response.json())
    assert len(created) == 3
    page = anon.get("/api/queue/entries?limit=2&offset=0")
    assert page.status_code == 200
    assert page.json()["total"] == 3
    assert len(page.json()["items"]) == 2
    detail = anon.get(f"/api/queue/entries/{created[0]['id']}")
    assert detail.status_code == 200
    assert detail.json()["events"][0]["event_type"] == "ARRIVED"
    events_page = anon.get("/api/audit/queue-events?limit=2")
    assert events_page.status_code == 200
    assert events_page.json()["total"] == 3
    assert len(events_page.json()["items"]) == 2
    auth_events = anon.get("/api/auth/events")
    assert auth_events.status_code == 200
    assert auth_events.json()["total"] >= 1
    assert admin.role == "ADMIN"


def test_users_repository_finds_case_insensitively(session: Session) -> None:
    """Username and email lookup tolerate case differences."""
    user = ensure_user(session, role="ADMIN", username="case.user")
    repo = UserRepository(session)
    assert repo.get_by_username("CASE.USER").id == user.id
    assert repo.get_by_email(user.email.upper()).id == user.id


def test_sessions_list_and_revoke_own_session(anon: TestClient, session: Session) -> None:
    """A user can list and revoke one of their own live sessions."""
    ensure_user(session, role="ADMIN")
    first = TestClient(app)
    login = first.post(
        "/api/auth/login", json={"username": "admin-test", "password": TEST_PASSWORD}
    )
    assert login.status_code == 200
    first.headers["X-CSRF-Token"] = first.cookies.get("hqms_csrf")
    sessions = first.get("/api/auth/sessions")
    assert sessions.status_code == 200
    listing = sessions.json()
    assert len(listing) == 1
    assert listing[0]["current"] is True
    removed = first.delete(f"/api/auth/sessions/{listing[0]['id']}")
    assert removed.status_code == 204
    assert first.get("/api/auth/me").status_code == 401
    first.close()


def test_login_rate_limit_returns_429(
    anon: TestClient, session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Repeated failed sign-ins for the same identifier are rate limited."""
    from app.services import auth_service as auth_module

    monkeypatch.setattr(
        auth_module,
        "_LOGIN_LIMITER",
        auth_module.LoginRateLimiter(limit=2, window_seconds=60),
    )
    ensure_user(session, role="VIEWER", username="limit.user")
    for _ in range(2):
        failed = anon.post(
            "/api/auth/login",
            json={"username": "limit.user", "password": "wrong-password"},
        )
        assert failed.status_code == 401
    blocked = anon.post(
        "/api/auth/login",
        json={"username": "limit.user", "password": TEST_PASSWORD},
    )
    assert blocked.status_code == 429
    assert blocked.json()["error"]["code"] == "RATE_LIMITED"


def test_oauth_start_and_callback_are_server_mediated(
    anon: TestClient,
    session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """OAuth state is checked and the server alone exchanges the Supabase code."""
    from app.services.supabase_auth import SupabaseAuthAdapter, SupabaseIdentity

    monkeypatch.setattr(settings, "supabase_url", "https://example.supabase.co")
    monkeypatch.setattr(settings, "supabase_anon_key", "server-only-anon-key")
    ensure_user(session, role="VIEWER", username="oauth.user")
    user = session.query(User).filter_by(username="oauth.user").one()
    user.email = "oauth.user@hqms.test"
    session.commit()

    start = anon.get("/api/auth/oauth/start", follow_redirects=False)
    assert start.status_code == 302
    location = start.headers["location"]
    assert location.startswith("https://example.supabase.co/auth/v1/authorize?")
    assert "code_challenge=" in location
    assert "server-only-anon-key" not in location
    state = anon.cookies.get("hqms_oauth_state")
    assert state

    def fake_exchange(self, code: str, *, code_verifier: str | None = None) -> SupabaseIdentity:
        assert code == "one-time-code"
        assert code_verifier
        return SupabaseIdentity(subject="supabase-subject-1", email="oauth.user@hqms.test")

    monkeypatch.setattr(SupabaseAuthAdapter, "exchange_code", fake_exchange)
    callback = anon.get(
        f"/api/auth/oauth/callback?code=one-time-code&state={state}",
        follow_redirects=False,
    )
    assert callback.status_code == 302
    assert callback.headers["location"] == "/"
    assert anon.cookies.get("hqms_session")
    me = anon.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["username"] == "oauth.user"
    assert "hqms_session=" not in callback.text


def test_oauth_callback_rejects_bad_state(anon: TestClient) -> None:
    """A missing or mismatched OAuth state is rejected before any code exchange."""
    response = anon.get(
        "/api/auth/oauth/callback?code=abc&state=mismatch", follow_redirects=False
    )
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "INVALID_CREDENTIALS"


def test_priority_override_is_admin_only_and_audited(anon: TestClient, session: Session) -> None:
    """Admins may reprioritise a waiting ticket; the event records the change."""
    _login(anon, session, role="ADMIN")
    reception = TestClient(app)
    _login(reception, session, role="RECEPTIONIST")
    created = anon.post("/api/patients", json={"triage_level": 3})
    assert created.status_code == 201
    entry_id = created.json()["id"]

    forbidden = reception.patch(f"/api/queue/{entry_id}/priority", json={"triage_level": 1})
    assert forbidden.status_code == 403

    updated = anon.patch(f"/api/queue/{entry_id}/priority", json={"triage_level": 1})
    assert updated.status_code == 200
    assert updated.json()["triage_level"] == 1
    detail = anon.get(f"/api/queue/entries/{entry_id}")
    assert detail.status_code == 200
    priority_event = next(
        event for event in detail.json()["events"] if event["event_type"] == "PRIORITY_CHANGED"
    )
    assert priority_event["detail"] == "triage 3->1"

    anon.post("/api/queue/call-next", json={"doctor_id": 1})
    not_waiting = anon.patch(f"/api/queue/{entry_id}/priority", json={"triage_level": 2})
    assert not_waiting.status_code == 409
    assert not_waiting.json()["error"]["code"] == "INVALID_TRANSITION"
    reception.close()


def test_demo_accounts_are_development_only(
    anon: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Demo sign-in shortcuts are hidden unless HQMS_DEV=1 is set."""
    monkeypatch.setattr(settings, "dev_enabled", False)
    response = anon.get("/api/auth/demo-accounts")
    assert response.status_code == 200
    assert response.json() == {"enabled": False, "password": "", "accounts": []}


def test_demo_accounts_lists_only_seeded_active_roles(
    anon: TestClient, session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Demo catalogue returns existing active demo accounts in catalogue order."""
    monkeypatch.setattr(settings, "dev_enabled", True)
    ensure_user(session, role="ADMIN", username="admin")
    ensure_user(session, role="DOCTOR", username="doctor1")
    response = anon.get("/api/auth/demo-accounts")
    assert response.status_code == 200
    body = response.json()
    assert body["enabled"] is True
    assert body["password"] == settings.demo_password
    assert [account["username"] for account in body["accounts"]] == ["admin", "doctor1"]
    assert [account["role"] for account in body["accounts"]] == ["ADMIN", "DOCTOR"]
    assert all(account["label"] and account["description"] for account in body["accounts"])


def test_patient_register_issues_pii_free_session(anon: TestClient) -> None:
    """Welcome-page registration creates a PATIENT account with no staff access."""
    response = anon.post(
        "/api/auth/register",
        json={"username": "patient.one", "password": "patient-pass-123"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["role"] == "PATIENT"
    assert body["permissions"] == []
    assert body["email"] is None
    assert "name" not in body and "phone" not in body
    assert any(item.startswith("hqms_session=") for item in response.headers.get_list("set-cookie"))

    # The same session can read /auth/me but cannot use staff-only endpoints.
    assert anon.get("/api/auth/me").status_code == 200
    assert anon.get("/api/doctors").status_code == 403

    # Signing out and back in goes through the shared username/password login.
    anon.headers["X-CSRF-Token"] = anon.cookies.get("hqms_csrf")
    assert anon.post("/api/auth/logout").status_code == 204
    login = anon.post(
        "/api/auth/login",
        json={"username": "patient.one", "password": "patient-pass-123"},
    )
    assert login.status_code == 200
    assert login.json()["role"] == "PATIENT"


def test_patient_register_rejects_duplicates_and_weak_credentials(anon: TestClient) -> None:
    """Registration is unique and applies the same password policy as staff accounts."""
    first = anon.post(
        "/api/auth/register",
        json={"username": "patient.two", "password": "patient-pass-123"},
    )
    assert first.status_code == 200

    duplicate = anon.post(
        "/api/auth/register",
        json={"username": "PATIENT.TWO", "password": "patient-pass-123"},
    )
    assert duplicate.status_code == 409
    assert duplicate.json()["error"]["code"] == "CONFLICT"

    weak = anon.post(
        "/api/auth/register",
        json={"username": "p", "password": "short"},
    )
    assert weak.status_code == 422
    assert weak.json()["error"]["code"] == "VALIDATION_ERROR"
