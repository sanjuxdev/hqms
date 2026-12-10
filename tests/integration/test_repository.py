"""Repository persistence and privacy tests."""

from datetime import datetime

import pytest
from sqlalchemy.exc import IntegrityError

from app.enums import EventType, Status
from app.models import Patient, QueueEntry, QueueEvent
from app.repositories import QueueRepository

NOW = datetime(2026, 1, 12, 9, 0, 0)


def _entry(repo: QueueRepository, triage: int = 3, ticket: str = "R-001") -> QueueEntry:
    patient = repo.add_patient(triage, NOW)
    return repo.add_entry(patient.id, ticket, triage, NOW)


def test_add_patient_stores_no_pii(session: object) -> None:
    """NFR-03: patient data contains only an anonymous id, triage, and time."""
    repo = QueueRepository(session)  # type: ignore[arg-type]
    patient = repo.add_patient(1, NOW)
    assert set(Patient.__table__.columns.keys()) == {"id", "triage_level", "created_at"}
    assert patient.triage_level == 1


def test_add_entry_defaults_waiting(session: object) -> None:
    """FR-01: new entries start WAITING with lifecycle times unset."""
    repo = QueueRepository(session)  # type: ignore[arg-type]
    entry = _entry(repo)
    assert entry.status == Status.WAITING.value
    assert entry.called_at is entry.started_at is entry.completed_at is None


def test_ticket_code_unique(session: object) -> None:
    """FR-02: ticket codes are unique in persistence."""
    repo = QueueRepository(session)  # type: ignore[arg-type]
    _entry(repo, ticket="R-001")
    patient = repo.add_patient(3, NOW)
    with pytest.raises(IntegrityError):
        repo.add_entry(patient.id, "R-001", 3, NOW)


def test_invalid_status_rejected(session: object) -> None:
    """FR-09: the database check constraint rejects unknown states."""
    repo = QueueRepository(session)  # type: ignore[arg-type]
    entry = _entry(repo)
    entry.status = "FOO"
    with pytest.raises(IntegrityError):
        session.commit()  # type: ignore[attr-defined]


def test_event_persisted_with_timestamp(session: object) -> None:
    """FR-10: an event round-trips with its timestamp and transition."""
    repo = QueueRepository(session)  # type: ignore[arg-type]
    entry = _entry(repo)
    event = repo.add_event(entry.id, EventType.ARRIVED, None, Status.WAITING, None, NOW)
    session.commit()  # type: ignore[attr-defined]
    stored = session.get(QueueEvent, event.id)  # type: ignore[attr-defined]
    assert stored is not None
    assert stored.occurred_at == NOW
    assert stored.to_status == "WAITING"


def test_events_are_append_only(session: object) -> None:
    """FR-10: repository exposes neither event update nor delete operations."""
    repo = QueueRepository(session)  # type: ignore[arg-type]
    assert not hasattr(repo, "delete_event")
    assert not hasattr(repo, "update_event")


def test_list_waiting_excludes_other_statuses(session: object) -> None:
    """FR-03: waiting queries exclude entries in other states."""
    repo = QueueRepository(session)  # type: ignore[arg-type]
    waiting = _entry(repo)
    completed = _entry(repo, ticket="R-002")
    completed.status = Status.COMPLETED.value
    session.flush()  # type: ignore[attr-defined]
    assert repo.list_waiting() == [waiting]


def test_foreign_key_requires_patient(session: object) -> None:
    """NFR-02: database constraints prevent orphan queue entries."""
    session.add(  # type: ignore[attr-defined]
        QueueEntry(
            patient_id="missing",
            ticket_code="R-999",
            triage_level=3,
            status="WAITING",
            arrived_at=NOW,
        )
    )
    with pytest.raises(IntegrityError):
        session.commit()  # type: ignore[attr-defined]


def test_repository_reads_doctors_events_and_entries(session: object) -> None:
    """NFR-06: repository query methods return persisted records."""
    repo = QueueRepository(session)  # type: ignore[arg-type]
    doctor = repo.add_doctor("Doctor 1")
    entry = _entry(repo)
    repo.add_event(entry.id, EventType.ARRIVED, None, Status.WAITING, doctor.id, NOW)
    session.commit()  # type: ignore[attr-defined]
    assert repo.get_entry(entry.id) is entry
    assert repo.list_doctors() == [doctor]
    assert repo.doctor_active_entry(doctor.id) is None
    assert len(repo.list_events(10)) == 1
    assert repo.list_events(0) == []
    assert repo.count_prefix_today("R", NOW.date()) == 1


def test_active_doctor_entry_is_found(session: object) -> None:
    """FR-05: active-entry lookup identifies CALLED and IN_SERVICE entries."""
    repo = QueueRepository(session)  # type: ignore[arg-type]
    doctor = repo.add_doctor("Doctor 1")
    entry = _entry(repo)
    entry.status = Status.CALLED.value
    entry.doctor_id = doctor.id
    session.flush()  # type: ignore[attr-defined]
    assert repo.doctor_active_entry(doctor.id) is entry


def test_claim_and_lifecycle_status_updates(session: object) -> None:
    """FR-05, FR-06: repository claims atomically and sets lifecycle timestamps."""
    repo = QueueRepository(session)  # type: ignore[arg-type]
    doctor = repo.add_doctor("Doctor 1")
    entry = _entry(repo)

    assert repo.claim(entry.id, doctor.id, NOW) is True
    assert repo.claim(entry.id, doctor.id, NOW) is False
    assert repo.get_doctor(doctor.id) is doctor
    assert repo.get_doctor(999) is None

    repo.set_status(entry, Status.IN_SERVICE, NOW)
    assert entry.started_at == NOW
    repo.set_status(entry, Status.COMPLETED, NOW)
    assert entry.completed_at == NOW


def test_missing_entries_and_doctors_return_none(session: object) -> None:
    """NFR-06: missing repository records return None instead of raising."""
    repo = QueueRepository(session)  # type: ignore[arg-type]
    assert repo.get_entry(999) is None
    assert repo.get_doctor(999) is None
