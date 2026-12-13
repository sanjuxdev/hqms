"""Queue use cases coordinating domain rules and repository transactions."""

import logging
from datetime import datetime, timezone
from typing import Any

from sqlalchemy.orm import Session

from app.domain import assert_transition, format_ticket, pick_next
from app.enums import EventType, Status, TriageLevel
from app.errors import DoctorBusy, NotFound, QueueEmpty
from app.models import Doctor, QueueEntry
from app.repositories import QueueRepository

logger = logging.getLogger(__name__)


def utcnow() -> datetime:
    """Return naive UTC time for default service operation timestamps."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


class QueueService:
    """Implement registration, claiming, and lifecycle state changes."""

    def __init__(self, session: Session, clock=utcnow) -> None:
        self.session = session
        self.clock = clock
        self.repo = QueueRepository(session)

    def register(self, triage: TriageLevel):
        """FR-01: create an anonymous waiting entry with unique daily ticket."""
        now = self.clock()
        patient = self.repo.add_patient(int(triage), now)
        prefix = format_ticket(triage, 0)[0]
        seq = self.repo.count_prefix_today(prefix, now.date()) + 1
        entry = self.repo.add_entry(patient.id, format_ticket(triage, seq), int(triage), now)
        self.repo.add_event(entry.id, EventType.ARRIVED, None, Status.WAITING, None, now)
        self.session.commit()
        logger.info("Queue entry %s registered", entry.ticket_code)
        return entry

    def call_next(self, doctor_id: int):
        """FR-04: atomically assign the highest-priority waiting patient."""
        doctor = self.repo.get_doctor(doctor_id)
        if doctor is None or not doctor.is_active:
            raise NotFound(f"Doctor {doctor_id} not found")
        if self.repo.doctor_active_entry(doctor_id):
            raise DoctorBusy(f"Doctor {doctor_id} already has a patient")
        for _ in range(10):
            candidate = pick_next(self.repo.list_waiting())
            if candidate is None:
                raise QueueEmpty("No patients waiting")
            now = self.clock()
            if self.repo.claim(candidate.id, doctor_id, now):
                self.repo.add_event(
                    candidate.id, EventType.CALLED, Status.WAITING, Status.CALLED, doctor_id, now
                )
                self.session.commit()
                logger.info("Queue entry %s called by doctor %s", candidate.ticket_code, doctor_id)
                return self.repo.get_entry(candidate.id)
            self.session.rollback()
            if self.repo.doctor_active_entry(doctor_id):
                raise DoctorBusy(f"Doctor {doctor_id} already has a patient")
        raise QueueEmpty("Could not claim a patient, try again")

    def list_waiting(self) -> list[QueueEntry]:
        """FR-03: return waiting entries in triage-priority FIFO order."""
        remaining = list(self.repo.list_waiting())
        ordered: list[QueueEntry] = []
        while (entry := pick_next(remaining)) is not None:
            ordered.append(entry)
            remaining.remove(entry)
        return ordered

    def snapshot(self) -> dict[str, list[QueueEntry]]:
        """FR-11: gather active tickets and the ten highest-priority waiters."""
        active = self.repo.list_active_entries()
        active.sort(key=lambda entry: (entry.doctor_id or 0, entry.id))
        return {"now_serving": active, "next": self.list_waiting()[:10]}

    def doctors_with_active_entries(self) -> list[tuple[Doctor, QueueEntry | None]]:
        """Return each doctor together with their current called/in-service ticket."""
        return [
            (doctor, self.repo.doctor_active_entry(doctor.id))
            for doctor in self.repo.list_doctors()
        ]

    def recent_events(self, limit: int = 100) -> list[dict[str, Any]]:
        """Return the newest append-only audit events as transport-safe values."""
        return [
            {
                "id": event.id,
                "entry_id": event.entry_id,
                "event_type": event.event_type,
                "from_status": event.from_status,
                "to_status": event.to_status,
                "doctor_id": event.doctor_id,
                "occurred_at": event.occurred_at,
            }
            for event in self.repo.list_events(limit)
        ]

    def stream_snapshot(self) -> dict[str, list[dict[str, Any]]]:
        """Return a privacy-safe ticket/doctor projection for the public display."""
        now_serving = [
            {
                "doctor": doctor.name,
                "ticket": entry.ticket_code,
            }
            for doctor, entry in self.doctors_with_active_entries()
            if entry is not None
        ]
        return {
            "now_serving": now_serving,
            "next": [entry.ticket_code for entry in self.list_waiting()[:10]],
        }

    def start(self, entry_id: int):
        """Move a called entry into service."""
        return self._move(entry_id, Status.IN_SERVICE, EventType.STARTED)

    def complete(self, entry_id: int):
        """Complete a patient currently receiving service."""
        return self._move(entry_id, Status.COMPLETED, EventType.COMPLETED)

    def no_show(self, entry_id: int):
        """Mark a called patient who did not arrive as a no-show."""
        return self._move(entry_id, Status.NO_SHOW, EventType.NO_SHOW)

    def cancel(self, entry_id: int):
        """Cancel an entry that is still waiting."""
        return self._move(entry_id, Status.CANCELLED, EventType.CANCELLED)

    def _move(self, entry_id: int, new: Status, event: EventType):
        """Validate a lifecycle transition, append its event, and commit."""
        entry = self.repo.get_entry(entry_id)
        if entry is None:
            raise NotFound(f"Entry {entry_id} not found")
        current = Status(entry.status)
        assert_transition(current, new)
        now = self.clock()
        self.repo.set_status(entry, new, now)
        self.repo.add_event(entry.id, event, current, new, entry.doctor_id, now)
        self.session.commit()
        logger.info("Queue entry %s transitioned %s -> %s", entry.ticket_code, current, new)
        return entry
