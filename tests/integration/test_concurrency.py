"""File-backed SQLite concurrency checks for atomic queue claims."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path

from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import sessionmaker

from app.database import Base
from app.enums import EventType, TriageLevel
from app.models import Doctor, Patient, QueueEntry, QueueEvent
from app.services.queue_service import QueueService


def _run_parallel_claims(tmp_path: Path, worker_count: int, entry_count: int) -> None:
    """Exercise atomic claims with one task per doctor against file-backed SQLite."""
    database_path = tmp_path / f"concurrency-{worker_count}.db"
    engine = create_engine(
        f"sqlite:///{database_path}",
        connect_args={"check_same_thread": False, "timeout": 30},
    )

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection: object, _record: object) -> None:
        cursor = connection.cursor()  # type: ignore[attr-defined]
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    now = datetime(2026, 1, 12, 9)
    with factory.begin() as session:
        doctors = [
            Doctor(name=f"Doctor {index}", is_active=True)
            for index in range(worker_count)
        ]
        session.add_all(doctors)
        for index in range(entry_count):
            patient = Patient(triage_level=int(TriageLevel.ROUTINE), created_at=now)
            session.add(patient)
            session.flush()
            session.add(
                QueueEntry(
                    patient_id=patient.id,
                    ticket_code=f"R-{index + 1:03d}",
                    triage_level=int(TriageLevel.ROUTINE),
                    status="WAITING",
                    arrived_at=now + timedelta(seconds=index),
                )
            )

    def call_rounds(doctor_id: int) -> tuple[int, str | None]:
        successes = 0
        failure = None
        for _ in range((entry_count + worker_count - 1) // worker_count):
            with factory() as session:
                try:
                    service = QueueService(session, clock=lambda: now)
                    entry = service.call_next(doctor_id)
                    service.start(entry.id)
                    service.complete(entry.id)
                    successes += 1
                except Exception as exc:
                    session.rollback()
                    failure = repr(exc)
                    break
        return successes, failure

    try:
        with ThreadPoolExecutor(max_workers=worker_count) as pool:
            results = list(pool.map(call_rounds, range(1, worker_count + 1)))
        with factory() as session:
            called = list(
                session.scalars(
                    select(QueueEntry).where(QueueEntry.doctor_id.is_not(None))
                ).all()
            )
            call_events = list(
                session.scalars(
                    select(QueueEvent).where(QueueEvent.event_type == EventType.CALLED.value)
                ).all()
            )
            assert all(failure is None for _, failure in results), results
            assert len(called) == sum(successes for successes, _ in results)
            assert len({entry.id for entry in called}) == len(called)
            assert len(call_events) == len(called)
            assert {entry.doctor_id for entry in called} == set(range(1, worker_count + 1))
            assert all(entry.status == "COMPLETED" for entry in called)
            for doctor_id in range(1, worker_count + 1):
                active = [
                    entry
                    for entry in called
                    if entry.doctor_id == doctor_id
                    and entry.status in {"CALLED", "IN_SERVICE"}
                ]
                assert len(active) <= 1
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


def test_parallel_calls_claim_distinct_entries(tmp_path: Path) -> None:
    """NFR-02: five doctors concurrently claim distinct entries and log once."""
    _run_parallel_claims(tmp_path, worker_count=5, entry_count=20)


def test_concurrency_50_parallel_calls_no_duplicates(tmp_path: Path) -> None:
    """NFR-02: fifty simultaneous doctors never double-claim the same ticket."""
    _run_parallel_claims(tmp_path, worker_count=50, entry_count=50)
