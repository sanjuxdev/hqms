"""Regression tests for Phase 8 database integrity and bug fixes (A-E)."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from app.api import dependencies
from app.config import settings
from app.database import Base, _set_sqlite_pragmas
from app.enums import Status, TriageLevel
from app.errors import DoctorBusy
from app.main import app
from app.models import Doctor, Patient, QueueEntry
from app.services.queue_service import QueueService
from tests.auth_util import authenticate_client


def test_parallel_register_no_integrity_error(tmp_path: Path) -> None:
    """Bug A: 30 simultaneous registrations must all succeed with distinct ticket codes."""
    db_path = tmp_path / "parallel_register.db"
    engine = create_engine(
        f"sqlite:///{db_path}",
        connect_args={"check_same_thread": False, "timeout": 30},
    )
    event.listen(engine, "connect", _set_sqlite_pragmas)
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    now = datetime(2026, 1, 12, 9, 0, 0)

    def register_one(_idx: int) -> str:
        with factory() as db:
            svc = QueueService(db, clock=lambda: now)
            entry = svc.register(TriageLevel.ROUTINE)
            return entry.ticket_code

    try:
        with ThreadPoolExecutor(max_workers=30) as pool:
            tickets = list(pool.map(register_one, range(30)))
        assert len(tickets) == 30
        assert len(set(tickets)) == 30
        assert sorted(tickets) == [f"R-{i:03d}" for i in range(1, 31)]
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


def test_sqlite_foreign_keys_enabled_by_app_pragma(tmp_path: Path) -> None:
    """Bug B: app.database._set_sqlite_pragmas must enable PRAGMA foreign_keys=ON."""
    db_path = tmp_path / "fk_check.db"
    engine = create_engine(
        f"sqlite:///{db_path}",
        connect_args={"check_same_thread": False},
    )
    event.listen(engine, "connect", _set_sqlite_pragmas)
    Base.metadata.create_all(engine)
    try:
        with engine.connect() as conn:
            fk_on = conn.execute(text("PRAGMA foreign_keys")).scalar_one()
            assert fk_on == 1
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


def test_partial_unique_index_one_active_patient_per_doctor(session: Session) -> None:
    """Bug C: DB partial unique index rejects two CALLED/IN_SERVICE rows for one doctor."""
    now = datetime(2026, 1, 12, 9, 0, 0)
    doc = Doctor(name="Doctor 1", is_active=True)
    p1 = Patient(triage_level=1, created_at=now)
    p2 = Patient(triage_level=2, created_at=now)
    p3 = Patient(triage_level=3, created_at=now)
    session.add_all([doc, p1, p2, p3])
    session.flush()

    # Completed entries for the same doctor are allowed.
    session.add(
        QueueEntry(
            patient_id=p3.id,
            ticket_code="R-001",
            triage_level=3,
            status=Status.COMPLETED.value,
            doctor_id=doc.id,
            arrived_at=now,
        )
    )
    session.add(
        QueueEntry(
            patient_id=p1.id,
            ticket_code="E-001",
            triage_level=1,
            status=Status.CALLED.value,
            doctor_id=doc.id,
            arrived_at=now,
        )
    )
    session.commit()

    # A second active (IN_SERVICE or CALLED) entry for the same doctor must fail at DB level.
    session.add(
        QueueEntry(
            patient_id=p2.id,
            ticket_code="U-001",
            triage_level=2,
            status=Status.IN_SERVICE.value,
            doctor_id=doc.id,
            arrived_at=now,
        )
    )
    with pytest.raises(IntegrityError):
        session.commit()
    session.rollback()


def test_concurrent_claim_integrity_error_raises_doctor_busy(
    session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Bug C: IntegrityError from concurrent claim rolls back and raises DoctorBusy."""
    svc = QueueService(session, clock=lambda: datetime(2026, 1, 12, 9, 0, 0))
    doc = svc.repo.add_doctor("Doctor 1")
    svc.repo.add_patient(1, datetime(2026, 1, 12, 9, 0, 0))
    session.commit()
    svc.register(TriageLevel.EMERGENCY)
    svc.register(TriageLevel.URGENT)

    def simulate_race_claim(_entry_id: int, _doctor_id: int, _now: datetime) -> bool:
        raise IntegrityError("INSERT/UPDATE", {}, Exception("uq_active_doctor_entry"))

    monkeypatch.setattr(svc.repo, "claim", simulate_race_claim)
    with pytest.raises(DoctorBusy):
        svc.call_next(doc.id)


def test_api_timestamps_have_trailing_z(session: Session) -> None:
    """Bug D: every API timestamp must be serialized with a trailing Z."""
    now = datetime(2026, 1, 12, 9, 15, 3)
    svc = QueueService(session, clock=lambda: now)
    svc.repo.add_doctor("Doctor 1")
    session.commit()

    def override_service() -> QueueService:
        return svc

    app.dependency_overrides[dependencies.get_service] = override_service
    app.dependency_overrides[dependencies.get_db] = lambda: session
    try:
        client = TestClient(app)
        authenticate_client(client, session, role="ADMIN")
        reg = client.post("/api/patients", json={"triage_level": 1})
        assert reg.status_code == 201
        assert reg.json()["arrived_at"].endswith("Z")

        queue = client.get("/api/queue")
        assert queue.status_code == 200
        assert queue.json()[0]["arrived_at"].endswith("Z")

        called = client.post("/api/queue/call-next", json={"doctor_id": 1})
        assert called.status_code == 200
        assert called.json()["arrived_at"].endswith("Z")
        assert called.json()["called_at"].endswith("Z")

        doctors = client.get("/api/doctors")
        assert doctors.status_code == 200
        assert doctors.json()[0]["current_entry"]["called_at"].endswith("Z")

        snapshot = client.get("/api/queue/snapshot")
        assert snapshot.status_code == 200
        assert snapshot.json()["now_serving"][0]["called_at"].endswith("Z")

        events = client.get("/api/events")
        assert events.status_code == 200
        assert events.json()[0]["occurred_at"].endswith("Z")

        hourly = client.get("/api/stats/hourly?start_date=2026-01-12&end_date=2026-01-12")
        assert hourly.status_code == 200
        assert hourly.json()[0]["hour"].endswith("Z")
    finally:
        app.dependency_overrides.clear()


def test_synthetic_preserves_active_and_waiting_and_no_future_timestamps(
    session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Bug E: synthetic endpoint works with busy doctors/waiters and stays <= now."""
    fixed_now = datetime(2026, 1, 12, 9, 0, 0)
    svc = QueueService(session, clock=lambda: fixed_now)
    doc = svc.repo.add_doctor("Doctor 1")
    session.commit()

    active_entry = svc.register(TriageLevel.EMERGENCY)
    svc.call_next(doc.id)
    waiting_entry = svc.register(TriageLevel.ROUTINE)

    monkeypatch.setattr(settings, "dev_enabled", True)
    app.dependency_overrides[dependencies.get_service] = lambda: svc
    app.dependency_overrides[dependencies.get_db] = lambda: session
    try:
        client = TestClient(app)
        authenticate_client(client, session, role="ADMIN")
        res = client.post("/api/dev/synthetic", json={"count": 10, "seed": 42})
        assert res.status_code == 201
        assert res.json()["created"] == 10
    finally:
        app.dependency_overrides.clear()

    session.refresh(active_entry)
    session.refresh(waiting_entry)
    assert active_entry.status == Status.CALLED.value
    assert active_entry.doctor_id == doc.id
    assert waiting_entry.status == Status.WAITING.value

    all_entries = svc.repo.list_entries()
    for entry in all_entries:
        assert entry.arrived_at <= fixed_now + timedelta(seconds=1)
        if entry.called_at is not None:
            assert entry.called_at <= fixed_now + timedelta(seconds=1)
        if entry.started_at is not None:
            assert entry.started_at <= fixed_now + timedelta(seconds=1)
        if entry.completed_at is not None:
            assert entry.completed_at <= fixed_now + timedelta(seconds=1)


def test_triage_level_check_constraints_and_indexes(session: Session) -> None:
    """Schema CHECK constraints reject invalid triage levels and expected indexes exist."""
    now = datetime(2026, 1, 12, 9, 0, 0)
    bad_patient = Patient(triage_level=4, created_at=now)
    session.add(bad_patient)
    with pytest.raises(IntegrityError):
        session.commit()
    session.rollback()

    good_patient = Patient(triage_level=1, created_at=now)
    session.add(good_patient)
    session.flush()
    session.add(
        QueueEntry(
            patient_id=good_patient.id,
            ticket_code="E-001",
            triage_level=0,
            status=Status.WAITING.value,
            arrived_at=now,
        )
    )
    with pytest.raises(IntegrityError):
        session.commit()
    session.rollback()

    insp = inspect(session.get_bind())
    entry_indexes = {idx["name"] for idx in insp.get_indexes("queue_entries")}
    event_indexes = {idx["name"] for idx in insp.get_indexes("queue_events")}
    assert {"ix_entry_arrived_at", "ix_entry_patient_id", "uq_active_doctor_entry"} <= entry_indexes
    assert {"ix_event_entry_id", "ix_event_occurred_at"} <= event_indexes
    assert "ticket_counters" in insp.get_table_names()
    assert timezone.utc is not None
