"""Simulation traceability: auto-sim entries are flagged in the database and API."""

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.api import dependencies
from app.enums import TriageLevel
from app.main import app
from app.services.auto_sim_service import run_auto_sim_step
from app.services.queue_service import QueueService
from tests.auth_util import authenticate_client


def _authed_client(session: Session, service: QueueService) -> TestClient:
    """Override both service and DB providers so tests never touch the dev database."""
    app.dependency_overrides[dependencies.get_service] = lambda: service
    app.dependency_overrides[dependencies.get_db] = lambda: session
    client = TestClient(app)
    authenticate_client(client, session, role="ADMIN")
    return client


def _clear_overrides(client: TestClient) -> None:
    client.close()
    app.dependency_overrides.clear()


def test_auto_sim_step_flags_entry_as_simulation(
    session: Session,
    service: QueueService,
    doctors: list[object],
) -> None:
    """Auto-sim entries carry is_simulation=True and a sim:<session> source tag."""
    result = run_auto_sim_step(session, service, "trace-sim", 0)
    entry = result["entry"]
    assert entry.is_simulation is True
    assert entry.source == "sim:trace-sim"

    real = service.register(TriageLevel.ROUTINE)
    assert real.is_simulation is False
    assert real.source is None


def test_queue_entries_expose_simulation_flags_and_filter(
    session: Session,
    service: QueueService,
    doctors: list[object],
) -> None:
    """GET /api/queue/entries exposes the flags and supports is_simulation filtering."""
    run_auto_sim_step(session, service, "http-sim", 0)
    service.register(TriageLevel.ROUTINE)
    client = _authed_client(session, service)
    try:
        body = client.get("/api/queue/entries").json()
        assert body["total"] == 2
        sim = [item for item in body["items"] if item["is_simulation"]]
        real = [item for item in body["items"] if not item["is_simulation"]]
        assert len(sim) == 1
        assert sim[0]["source"] == "sim:http-sim"
        assert len(real) == 1
        assert real[0]["source"] is None

        only_sim = client.get("/api/queue/entries?is_simulation=true").json()
        assert only_sim["total"] == 1
        assert only_sim["items"][0]["is_simulation"] is True

        only_real = client.get("/api/queue/entries?is_simulation=false").json()
        assert only_real["total"] == 1
        assert only_real["items"][0]["is_simulation"] is False
    finally:
        _clear_overrides(client)


def test_audit_events_support_simulation_only_filter(
    session: Session,
    service: QueueService,
    doctors: list[object],
) -> None:
    """simulation_only=true returns just the sim:-tagged arrival events."""
    run_auto_sim_step(session, service, "audit-sim", 0)
    service.register(TriageLevel.ROUTINE)
    client = _authed_client(session, service)
    try:
        sim_events = client.get("/api/audit/queue-events?simulation_only=true").json()
        assert sim_events["total"] == 1
        assert sim_events["items"][0]["detail"] == "sim:audit-sim"

        # The sim step appends ARRIVED + CALLED events; the real patient adds ARRIVED.
        everything = client.get("/api/audit/queue-events").json()
        assert everything["total"] == 3

        legacy = client.get("/api/events?simulation_only=true")
        assert legacy.status_code == 200
        assert len(legacy.json()) == 1
        assert legacy.json()[0]["detail"] == "sim:audit-sim"
    finally:
        _clear_overrides(client)


def test_csv_export_includes_simulation_column(
    session: Session,
    service: QueueService,
    doctors: list[object],
) -> None:
    """The queue-history CSV carries a simulation flag per row."""
    run_auto_sim_step(session, service, "csv-sim", 0)
    service.register(TriageLevel.ROUTINE)
    client = _authed_client(session, service)
    try:
        export = client.get("/api/stats/export.csv?start_date=2026-01-12&end_date=2026-01-12")
        assert export.status_code == 200
        lines = export.text.strip().splitlines()
        assert lines[0].endswith(",simulation")
        flags = {line.rsplit(",", 1)[-1] for line in lines[1:]}
        assert flags == {"true", "false"}
    finally:
        _clear_overrides(client)