"""HTTP tests for filtered queue events, paginated audit, and CSV export."""

from collections.abc import Generator
from datetime import datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.database import get_db
from app.main import app
from app.services.queue_service import QueueService
from tests.auth_util import authenticate_client


@pytest.fixture
def api_client(session: Session, doctors: list[object]) -> Generator[TestClient, None, None]:
    """Bind an authenticated admin client to the isolated in-memory session."""
    del doctors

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


def _seed_entries(session: Session) -> list[int]:
    service = QueueService(session, clock=lambda: datetime(2026, 1, 12, 9))
    first = service.register(1)
    service.register(3)
    return [first.id]


def test_events_supports_filters_offset_and_total_header(
    api_client: TestClient, session: Session
) -> None:
    """GET /api/events preserves the list response while adding filters and total."""
    [entry_id] = _seed_entries(session)
    response = api_client.get(
        f"/api/events?event_type=ARRIVED&entry_id={entry_id}&limit=1&offset=0"
    )
    assert response.status_code == 200
    rows = response.json()
    assert len(rows) == 1
    assert rows[0]["event_type"] == "ARRIVED"
    assert rows[0]["entry_id"] == entry_id
    assert response.headers["X-Total-Count"] == "1"
    offset = api_client.get("/api/events?limit=1&offset=1")
    assert offset.status_code == 200
    assert len(offset.json()) == 1
    assert offset.headers["X-Total-Count"] == "2"
    empty = api_client.get("/api/events?event_type=COMPLETED")
    assert empty.status_code == 200
    assert empty.json() == []
    assert empty.headers["X-Total-Count"] == "0"


def test_queue_event_audit_envelope_has_total_and_filters(
    api_client: TestClient, session: Session
) -> None:
    """The audit envelope exposes total/page fields and date/type filters."""
    _seed_entries(session)
    page = api_client.get("/api/audit/queue-events?limit=1&offset=0")
    assert page.status_code == 200
    payload = page.json()
    assert payload["total"] == 2
    assert payload["limit"] == 1
    assert payload["offset"] == 0
    assert len(payload["items"]) == 1
    out_of_range = api_client.get(
        "/api/audit/queue-events?from=2026-01-13&to=2026-01-13"
    )
    assert out_of_range.status_code == 200
    assert out_of_range.json()["total"] == 0


def test_csv_export_is_privacy_safe_and_role_guarded(
    api_client: TestClient, session: Session
) -> None:
    """Admins/Viewers can download ticket-only CSV; reception receives 403."""
    _seed_entries(session)
    export = api_client.get("/api/stats/export.csv?start_date=2026-01-12&end_date=2026-01-12")
    assert export.status_code == 200
    assert export.headers["content-type"].startswith("text/csv")
    assert "attachment" in export.headers["content-disposition"]
    lines = export.text.strip().splitlines()
    assert lines[0] == (
        "ticket_code,triage_level,status,doctor_id,arrived_at,"
        "called_at,started_at,completed_at,simulation"
    )
    assert len(lines) == 3
    assert lines[1].startswith("E-001,1,WAITING,")
    assert "name" not in export.text.lower()
    assert "phone" not in export.text.lower()

    reception = TestClient(app)
    authenticate_client(reception, session, role="RECEPTIONIST")
    try:
        assert reception.get("/api/stats/export.csv").status_code == 403
        viewer = TestClient(app)
        authenticate_client(viewer, session, role="VIEWER")
        try:
            assert viewer.get("/api/stats/export.csv").status_code == 200
        finally:
            viewer.close()
    finally:
        reception.close()
