"""HTTP-level tests for the Phase 3 queue API."""

from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.database import get_db
from app.enums import TriageLevel
from app.main import app
from app.repositories import QueueRepository
from tests.auth_util import authenticate_client


@pytest.fixture

def client(session: Session) -> Generator[TestClient, None, None]:
    """Use an isolated in-memory DB and deterministic doctor IDs for each API test."""
    repo = QueueRepository(session)
    repo.add_doctor("Doctor 1")
    repo.add_doctor("Doctor 2")
    session.commit()

    def override_get_db() -> Generator[Session, None, None]:
        yield session

    app.dependency_overrides[get_db] = override_get_db
    client = TestClient(app)
    authenticate_client(client, session, role="ADMIN")
    try:
        yield client
    finally:
        client.close()
        app.dependency_overrides.pop(get_db, None)


def _register(client: TestClient, triage: TriageLevel) -> dict[str, object]:
    response = client.post("/api/patients", json={"triage_level": int(triage)})
    assert response.status_code == 201
    return response.json()


def test_protected_routes_require_a_session(session: Session) -> None:
    """F2: queue and analytics routes reject anonymous callers with 401."""
    def override_get_db() -> Generator[Session, None, None]:
        yield session

    app.dependency_overrides[get_db] = override_get_db
    try:
        client = TestClient(app)
        for path in ("/api/queue", "/api/doctors", "/api/events", "/api/stats/summary"):
            response = client.get(path)
            assert response.status_code == 401, path
            assert response.json()["error"]["code"] == "UNAUTHENTICATED"
        snapshot = client.get("/api/queue/snapshot")
        assert snapshot.status_code == 200
    finally:
        app.dependency_overrides.pop(get_db, None)


def test_mutations_require_csrf(client: TestClient) -> None:
    """F2: a valid session cookie without the CSRF header is rejected."""
    headers = dict(client.headers)
    client.headers.pop("X-CSRF-Token", None)
    try:
        response = client.post("/api/patients", json={"triage_level": 3})
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "FORBIDDEN"
    finally:
        client.headers.update(headers)


def test_register_returns_201_with_ticket(client: TestClient) -> None:
    """FR-01: register returns a created entry with a readable ticket."""
    result = _register(client, TriageLevel.ROUTINE)
    assert result["ticket_code"] == "R-001"
    assert result["patient_gender"] == "OTHER"


def test_register_accepts_synthetic_avatar_gender(client: TestClient) -> None:
    """Optional gender drives the generic live waiting-room avatar."""
    response = client.post(
        "/api/patients", json={"triage_level": 2, "gender": "FEMALE"}
    )
    assert response.status_code == 201
    assert response.json()["patient_gender"] == "FEMALE"
    invalid = client.post(
        "/api/patients", json={"triage_level": 2, "gender": "UNKNOWN"}
    )
    assert invalid.status_code == 422
    assert invalid.json()["error"]["code"] == "VALIDATION_ERROR"


def test_register_invalid_triage_422(client: TestClient) -> None:
    """FR-01: invalid or missing triage values are rejected."""
    invalid = client.post("/api/patients", json={"triage_level": 9})
    missing = client.post("/api/patients", json={})
    assert invalid.status_code == missing.status_code == 422
    assert invalid.json()["error"]["code"] == "VALIDATION_ERROR"
    assert "details" in missing.json()["error"]


def test_queue_listed_in_priority_order(client: TestClient) -> None:
    """FR-03: HTTP queue order follows emergency, urgent, routine priority."""
    _register(client, TriageLevel.ROUTINE)
    _register(client, TriageLevel.URGENT)
    _register(client, TriageLevel.EMERGENCY)
    response = client.get("/api/queue")
    assert response.status_code == 200
    assert [entry["ticket_code"] for entry in response.json()] == ["E-001", "U-001", "R-001"]


def test_call_next_returns_highest_priority(client: TestClient) -> None:
    """FR-04: HTTP call-next selects the highest-priority waiting entry."""
    _register(client, TriageLevel.ROUTINE)
    emergency = _register(client, TriageLevel.EMERGENCY)
    response = client.post("/api/queue/call-next", json={"doctor_id": 1})
    assert response.status_code == 200
    assert response.json()["id"] == emergency["id"]


def test_call_next_empty_404_queue_empty(client: TestClient) -> None:
    """FR-04: an empty queue maps to the stable QUEUE_EMPTY response."""
    response = client.post("/api/queue/call-next", json={"doctor_id": 1})
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "QUEUE_EMPTY"


def test_call_next_unknown_doctor_404(client: TestClient) -> None:
    """FR-04: unknown doctors map to NOT_FOUND."""
    _register(client, TriageLevel.ROUTINE)
    response = client.post("/api/queue/call-next", json={"doctor_id": 99})
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_busy_doctor_409(client: TestClient) -> None:
    """FR-05: a busy doctor receives a conflict response."""
    _register(client, TriageLevel.ROUTINE)
    _register(client, TriageLevel.URGENT)
    assert client.post("/api/queue/call-next", json={"doctor_id": 1}).status_code == 200
    response = client.post("/api/queue/call-next", json={"doctor_id": 1})
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "DOCTOR_BUSY"


def test_start_complete_flow(client: TestClient) -> None:
    """FR-06: start and complete endpoints progress a called entry."""
    entry = _register(client, TriageLevel.ROUTINE)
    called = client.post("/api/queue/call-next", json={"doctor_id": 1}).json()
    started = client.post(f"/api/queue/{entry['id']}/start")
    completed = client.post(f"/api/queue/{entry['id']}/complete")
    assert called["status"] == "CALLED"
    assert started.status_code == completed.status_code == 200
    assert started.json()["status"] == "IN_SERVICE"
    assert completed.json()["status"] == "COMPLETED"


def test_complete_waiting_entry_409(client: TestClient) -> None:
    """FR-09: illegal lifecycle actions map to INVALID_TRANSITION."""
    entry = _register(client, TriageLevel.ROUTINE)
    response = client.post(f"/api/queue/{entry['id']}/complete")
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "INVALID_TRANSITION"


def test_no_show_and_cancel_endpoints(client: TestClient) -> None:
    """FR-07, FR-08: no-show and cancellation endpoints map valid transitions."""
    no_show_entry = _register(client, TriageLevel.URGENT)
    client.post("/api/queue/call-next", json={"doctor_id": 1})
    no_show = client.post(f"/api/queue/{no_show_entry['id']}/no-show")
    cancel_entry = _register(client, TriageLevel.ROUTINE)
    cancelled = client.post(f"/api/queue/{cancel_entry['id']}/cancel")
    assert no_show.status_code == cancelled.status_code == 200
    assert no_show.json()["status"] == "NO_SHOW"
    assert cancelled.json()["status"] == "CANCELLED"


def test_unknown_entry_404(client: TestClient) -> None:
    """FR-09: an unknown entry ID maps to NOT_FOUND."""
    response = client.post("/api/queue/999/start")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_error_body_shape_consistent(client: TestClient) -> None:
    """NFR-06: domain errors have stable error code and message fields."""
    responses = [
        client.post("/api/queue/call-next", json={"doctor_id": 1}),
        client.post("/api/queue/999/start"),
    ]
    for response in responses:
        assert set(response.json()) == {"error"}
        assert set(response.json()["error"]) == {"code", "message"}


def test_response_has_no_pii_fields(client: TestClient) -> None:
    """NFR-03: public entry responses expose only the declared anonymous schema."""
    response = client.post("/api/patients", json={"triage_level": 3})
    # The registration route excludes the internal simulation flags from its
    # public response (see response_model_exclude in app/api/patients.py).
    assert set(response.json()) == {
        "id",
        "ticket_code",
        "triage_level",
        "status",
        "doctor_id",
        "patient_gender",
        "arrived_at",
        "called_at",
        "started_at",
        "completed_at",
    }


def test_snapshot_shape(client: TestClient) -> None:
    """FR-11: snapshot exposes active tickets and the next waiting tickets."""
    entry = _register(client, TriageLevel.EMERGENCY)
    called = client.post("/api/queue/call-next", json={"doctor_id": 1}).json()
    waiting = _register(client, TriageLevel.ROUTINE)
    response = client.get("/api/queue/snapshot")
    assert response.status_code == 200
    assert response.json()["now_serving"][0]["id"] == called["id"]
    assert response.json()["next"][0]["id"] == waiting["id"]
    assert entry["id"] == called["id"]


def test_list_doctors_includes_current_entry(client: TestClient) -> None:
    """FR-05: doctor listing identifies a doctor's currently called entry."""
    _register(client, TriageLevel.ROUTINE)
    client.post("/api/queue/call-next", json={"doctor_id": 1})
    response = client.get("/api/doctors")
    assert response.status_code == 200
    assert response.json()[0]["current_entry"]["ticket_code"] == "R-001"


@pytest.mark.parametrize(
    ("path", "payload"),
    [
        ("/api/patients", {"triage_level": 3}),
        ("/api/queue/call-next", {"doctor_id": 1}),
    ],
)
def test_request_validation(client: TestClient, path: str, payload: dict[str, int]) -> None:
    """NFR-06: required request fields accept valid payloads."""
    assert client.post(path, json=payload).status_code in {200, 201, 404}


def test_malformed_json_returns_422(client: TestClient) -> None:
    """NFR-06: malformed JSON returns the standard validation error envelope."""
    response = client.post(
        "/api/patients", content="{", headers={"content-type": "application/json"}
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_numeric_fields_reject_string_coercion(client: TestClient) -> None:
    """NFR-06: integer API controls reject strings instead of coercing them."""
    response = client.post("/api/queue/call-next", json={"doctor_id": "1"})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_extra_fields_rejected_422(client: TestClient) -> None:
    """NFR-06: public request contracts reject unspecified fields."""
    patient = client.post("/api/patients", json={"triage_level": 3, "name": "not accepted"})
    call = client.post("/api/queue/call-next", json={"doctor_id": 1, "override": True})
    assert patient.status_code == call.status_code == 422
    assert patient.json()["error"]["code"] == "VALIDATION_ERROR"
    assert call.json()["error"]["code"] == "VALIDATION_ERROR"


def test_no_personal_fields_anywhere_in_schema(session: Session) -> None:
    """NFR-03: persistence schemas contain no direct patient identifiers."""
    from sqlalchemy import inspect

    inspector = inspect(session.get_bind())
    columns: set[str] = set()
    for table in inspector.get_table_names():
        names = {column["name"].casefold() for column in inspector.get_columns(table)}
        if table == "users":
            # Staff accounts intentionally carry a synthetic work email; no
            # patient table and no other column may contain patient identifiers.
            names.discard("email")
        columns |= names
    forbidden = {
        "first_name", "last_name", "full_name", "patient_name", "phone",
        "phone_number", "email", "national_id", "ssn", "date_of_birth", "address",
    }
    assert not columns & forbidden
