"""Deterministic Phase 5 analytics, live API, and synthetic-data checks."""

import time
from collections.abc import Generator
from datetime import date, datetime, timedelta

import pandas as pd
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.api import stream as stream_api
from app.api.dependencies import get_analytics_service, get_db, get_service
from app.config import settings
from app.database import Base
from app.enums import Status, TriageLevel
from app.main import app
from app.models import Patient, QueueEntry
from app.services.analytics_service import (
    AnalyticsService,
    hourly,
    load_entries_df,
    summary,
    throughput,
)
from app.services.queue_service import QueueService
from app.synthetic import generate
from tests.auth_util import authenticate_client


@pytest.fixture
def analytics_client(session: Session, doctors: list[object]) -> Generator[TestClient, None, None]:
    """Bind HTTP tests to the isolated fixture DB with two idle synthetic doctors."""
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
        app.dependency_overrides.pop(get_service, None)
        app.dependency_overrides.pop(get_analytics_service, None)


def make_frame() -> pd.DataFrame:
    """Build hand-calculable queue data for means, quantiles, duration, and no-shows."""
    origin = datetime(2026, 1, 1, 9)
    return pd.DataFrame(
        [
            {"ticket": "E-001", "triage": 1, "status": "COMPLETED", "arrived_at": origin,
             "called_at": origin, "started_at": origin + timedelta(minutes=10),
             "completed_at": origin + timedelta(minutes=20)},
            {"ticket": "U-001", "triage": 2, "status": "COMPLETED", "arrived_at": origin,
             "called_at": origin, "started_at": origin + timedelta(minutes=20),
             "completed_at": origin + timedelta(minutes=30)},
            {"ticket": "R-001", "triage": 3, "status": "COMPLETED", "arrived_at": origin,
             "called_at": origin, "started_at": origin + timedelta(minutes=30),
             "completed_at": origin + timedelta(minutes=60)},
            {"ticket": "R-002", "triage": 3, "status": "NO_SHOW", "arrived_at": origin,
             "called_at": origin, "started_at": pd.NaT, "completed_at": pd.NaT},
        ]
    )


def test_wait_time_exact_values_and_p90_known_value() -> None:
    """FR-12: mean/median/p90 for known waits are computed exactly by hand."""
    result = summary(make_frame())
    emergency = result["by_triage"]["EMERGENCY"]
    urgent = result["by_triage"]["URGENT"]
    assert emergency["wait_mean_min"] == 10.0
    assert urgent["wait_mean_min"] == 20.0
    routine = result["by_triage"]["ROUTINE"]
    assert routine["wait_mean_min"] == 30.0
    assert routine["wait_median_min"] == 30.0
    assert routine["wait_p90_min"] == 30.0


def test_mean_median_p90_for_three_known_waits() -> None:
    """FR-12: waits of 10, 20, and 30 minutes have a 28-minute interpolated p90."""
    frame = make_frame().iloc[:3].copy()
    frame["triage"] = 1
    result = summary(frame)["by_triage"]["EMERGENCY"]
    assert result["wait_mean_min"] == 20.0
    assert result["wait_median_min"] == 20.0
    assert result["wait_p90_min"] == 28.0


def test_no_show_rate_and_service_duration_known_values() -> None:
    """FR-12: the fixture has one no-show in four finished visits and 20-minute service mean."""
    result = summary(make_frame())
    assert result["no_show_rate"] == 0.25
    assert result["service_mean_min"] == 16.67
    assert result["total_entries"] == 4


def test_empty_database_summary_no_crash(session: Session) -> None:
    """FR-12: empty persisted data returns zero counts and undefined averages."""
    result = AnalyticsService(session).summary()
    assert result["total_entries"] == 0
    assert result["by_triage"]["ROUTINE"]["wait_mean_min"] is None
    assert result["service_mean_min"] is None
    assert result["throughput_per_hour"] == 0.0
    assert result["no_show_rate"] == 0.0
    assert load_entries_df(session).empty


def test_throughput_zero_division_guard() -> None:
    """FR-12: a zero-duration completion window returns zero instead of dividing by zero."""
    frame = make_frame().iloc[:1].copy()
    frame["completed_at"] = frame["arrived_at"]
    assert throughput(frame) == 0.0
    assert throughput(pd.DataFrame()) == 0.0


def test_hourly_groups_arrivals_and_completions() -> None:
    """FR-12: hourly totals use each event timestamp's naive-UTC hour."""
    result = hourly(make_frame())
    assert result == [
        {"hour": "2026-01-01T09:00:00", "arrivals": 4, "completions": 2},
        {"hour": "2026-01-01T10:00:00", "arrivals": 0, "completions": 1},
    ]


def _fresh_session() -> tuple[Session, object]:
    """Create a separate temporary in-memory SQLite database for reproducibility checks."""
    engine = create_engine(
        "sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False}
    )
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    return factory(), engine


def test_synthetic_same_seed_same_result(session: Session) -> None:
    """FR-15: equal seed and clock values reproduce ticket levels and timestamps."""

    def first_clock() -> datetime:
        return datetime(2026, 1, 12, 9)

    first = generate(session, first_clock, count=35, seed=19)
    first_result = [
        (entry.triage_level, entry.status, entry.arrived_at, entry.started_at)
        for entry in first
    ]

    other_session, engine = _fresh_session()
    try:
        second = generate(other_session, first_clock, count=35, seed=19)
        second_result = [
            (entry.triage_level, entry.status, entry.arrived_at, entry.started_at)
            for entry in second
        ]
    finally:
        other_session.close()
        engine.dispose()
    assert first_result == second_result


def test_synthetic_generates_requested_count(session: Session, clock: object) -> None:
    """FR-15: count is the exact number of generated visits."""
    entries = generate(session, clock, count=12, seed=3)
    assert len(entries) == 12
    assert session.query(QueueEntry).count() == 12


def test_synthetic_only_valid_states_and_ordered_timestamps(
    session: Session, clock: object
) -> None:
    """FR-15/FR-09: simulation persists terminal states and monotonic lifecycle timestamps."""
    entries = generate(session, clock, count=40, seed=12)
    assert {entry.status for entry in entries} <= {Status.COMPLETED.value, Status.NO_SHOW.value}
    for entry in entries:
        assert entry.called_at is not None and entry.arrived_at <= entry.called_at
        if entry.status == Status.COMPLETED.value:
            assert entry.started_at is not None and entry.completed_at is not None
            assert entry.called_at <= entry.started_at <= entry.completed_at
        else:
            assert entry.started_at is None and entry.completed_at is None


def test_emergency_wait_lower_than_routine_on_synthetic_day(
    session: Session, clock: object
) -> None:
    """FR-03/FR-12: priority queue behavior yields lower average emergency waits."""
    generate(session, clock, count=140, seed=42)
    result = AnalyticsService(session).summary(
        start_date=date(2026, 1, 1), end_date=date(2026, 12, 31)
    )
    emergency = result["by_triage"]["EMERGENCY"]["wait_mean_min"]
    routine = result["by_triage"]["ROUTINE"]["wait_mean_min"]
    assert emergency is not None and routine is not None
    assert emergency < routine


def test_stats_endpoints_200(analytics_client: TestClient) -> None:
    """FR-12: analytics endpoints return the summary/hourly response contracts."""
    summary_response = analytics_client.get("/api/stats/summary")
    hourly_response = analytics_client.get("/api/stats/hourly")
    assert summary_response.status_code == hourly_response.status_code == 200
    assert summary_response.json()["total_entries"] == 0
    assert hourly_response.json() == []


def test_events_endpoint_returns_newest_events(
    analytics_client: TestClient, session: Session
) -> None:
    """FR-12: audit event reads are routed through QueueService in newest-first order."""
    service = QueueService(session, clock=lambda: datetime(2026, 1, 1, 9))
    service.register(TriageLevel.ROUTINE)
    service.register(TriageLevel.URGENT)
    events = analytics_client.get("/api/events?limit=1")
    assert events.status_code == 200
    assert len(events.json()) == 1
    assert events.json()[0]["event_type"] == "ARRIVED"


def test_synthetic_endpoint_guard_and_generation(
    analytics_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """FR-15: the dev route is hidden unless HQMS_DEV=1 is enabled."""
    disabled = analytics_client.post("/api/dev/synthetic", json={"count": 2, "seed": 8})
    assert disabled.status_code == 404
    monkeypatch.setattr(settings, "dev_enabled", True)
    response = analytics_client.post("/api/dev/synthetic", json={"count": 2, "seed": 8})
    assert response.status_code == 201
    assert response.json() == {"created": 2, "seed": 8}


def test_snapshot_reflects_call_next(analytics_client: TestClient) -> None:
    """FR-11: snapshot endpoint reflects a queue claim without leaking patient data."""
    registration = analytics_client.post("/api/patients", json={"triage_level": 1}).json()
    analytics_client.post("/api/queue/call-next", json={"doctor_id": 1})
    snapshot = analytics_client.get("/api/queue/snapshot").json()
    assert snapshot["now_serving"][0]["ticket_code"] == registration["ticket_code"]
    assert snapshot["next"] == []


def test_stream_endpoint_content_type(
    analytics_client: TestClient, session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    """FR-11: HTTP SSE returns event-stream and a privacy-safe active-ticket snapshot."""
    service = QueueService(session, clock=lambda: datetime(2026, 1, 1, 9))
    service.register(TriageLevel.URGENT)
    service.call_next(1)
    monkeypatch.setattr(
        stream_api,
        "SessionLocal",
        sessionmaker(bind=session.get_bind(), autoflush=False, expire_on_commit=False),
    )
    with analytics_client.stream("GET", "/api/stream") as response:
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/event-stream")
        assert response.headers["cache-control"] == "no-cache"
        message = next(response.iter_lines())
    assert message.startswith("data: ")
    assert "patient_id" not in message
    assert '"ticket": "U-001"' in message


def test_stats_response_time_under_300ms_with_500_entries(
    analytics_client: TestClient, session: Session
) -> None:
    """NFR-01: summary endpoint processes a representative 500-entry dataset under 300 ms."""
    origin = datetime(2026, 1, 1, 8)
    for index in range(500):
        patient = Patient(triage_level=(index % 3) + 1, created_at=origin)
        session.add(patient)
        session.flush()
        arrival = origin + timedelta(minutes=index)
        session.add(
            QueueEntry(
                patient_id=patient.id,
                ticket_code=f"T-{index:03d}",
                triage_level=patient.triage_level,
                status="COMPLETED",
                arrived_at=arrival,
                called_at=arrival,
                started_at=arrival + timedelta(minutes=5),
                completed_at=arrival + timedelta(minutes=15),
            )
        )
    session.commit()
    started = time.perf_counter()
    response = analytics_client.get("/api/stats/summary?start_date=2026-01-01&end_date=2026-01-01")
    elapsed = time.perf_counter() - started
    assert response.status_code == 200
    assert response.json()["total_entries"] == 500
    assert elapsed < 0.3
