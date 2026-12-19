"""Queue use cases coordinating domain rules and repository transactions."""

import logging
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import settings
from app.domain import assert_transition, format_ticket, pick_next
from app.enums import EventType, PatientGender, Status, TriageLevel
from app.errors import DoctorBusy, InvalidTransition, NotFound, QueueEmpty
from app.models import Doctor, QueueEntry
from app.repositories import QueueRepository

logger = logging.getLogger(__name__)
CLAIM_RETRIES = 100


def utcnow() -> datetime:
    """Return naive UTC time for default service operation timestamps."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


class QueueService:
    """Implement registration, claiming, and lifecycle state changes."""

    def __init__(
        self,
        session: Session,
        clock=utcnow,
        grace_minutes: int | None = None,
        aging_minutes: int | None = None,
    ) -> None:
        self.session = session
        self.clock = clock
        self.grace_minutes = settings.grace_minutes if grace_minutes is None else grace_minutes
        self.aging_minutes = settings.aging_minutes if aging_minutes is None else aging_minutes
        if self.grace_minutes < 0 or self.aging_minutes < 0:
            raise ValueError("grace_minutes and aging_minutes must be non-negative")
        self.repo = QueueRepository(session)

    def register(
        self,
        triage: TriageLevel,
        gender: PatientGender = PatientGender.OTHER,
        *,
        auto_route: bool = False,
        arrival_detail: str | None = None,
        is_simulation: bool = False,
        source: str | None = None,
    ):
        """FR-01: create an anonymous waiting entry with unique daily ticket.

        With auto_route enabled, an emergency inherits the room of the most
        recently entered patient (falling back to a free or preemptable room
        when no valid predecessor room exists).
        """
        now = self.clock()
        gender_value = gender.value if isinstance(gender, PatientGender) else str(gender)
        patient = self.repo.add_patient(int(triage), now)
        prefix = format_ticket(triage, 0)[0]
        seq = self.repo.next_ticket_number(prefix, now.date())
        entry = self.repo.add_entry(
            patient.id,
            format_ticket(triage, seq),
            int(triage),
            now,
            gender_value,
            is_simulation=is_simulation,
            source=source,
        )
        detail = arrival_detail[:64] if arrival_detail else None
        self.repo.add_event(
            entry.id,
            EventType.ARRIVED,
            None,
            Status.WAITING,
            None,
            now,
            detail=detail,
        )
        if auto_route and int(triage) == int(TriageLevel.EMERGENCY):
            self._auto_route_emergency(entry, now)
        self.session.commit()
        if auto_route:
            self.session.refresh(entry)
        logger.info("Queue entry %s registered", entry.ticket_code)
        return entry

    def _auto_route_emergency(self, entry: QueueEntry, now: datetime) -> QueueEntry:
        """Assign an emergency to the most recently entered patient's room, or fallback."""
        doctors = [doctor for doctor in self.repo.list_doctors() if doctor.is_active]
        active_doctor_map = {doctor.id: doctor for doctor in doctors}

        predecessor = self.repo.get_most_recent_predecessor(entry.id, entry.arrived_at)
        fallback_reason: str | None = None

        if predecessor is None:
            fallback_reason = "fallback: no predecessor"
        elif predecessor.doctor_id is None:
            fallback_reason = f"fallback: {predecessor.ticket_code} unassigned"
        elif predecessor.doctor_id not in active_doctor_map:
            fallback_reason = f"fallback: room {predecessor.doctor_id} unavailable"
        else:
            target_doctor_id = predecessor.doctor_id
            occupant = self.repo.doctor_active_entry(target_doctor_id)
            if occupant is not None:
                prev_status = occupant.status
                self.repo.release_called(occupant, now)
                self.repo.add_event(
                    occupant.id,
                    EventType.PREEMPTED,
                    prev_status,
                    Status.WAITING,
                    target_doctor_id,
                    now,
                    detail=f"preempted by {entry.ticket_code}"[:64],
                )
            if self.repo.claim(entry.id, target_doctor_id, now):
                self.repo.add_event(
                    entry.id,
                    EventType.CALLED,
                    Status.WAITING,
                    Status.CALLED,
                    target_doctor_id,
                    now,
                    detail=f"inherited from {predecessor.ticket_code}"[:64],
                )
                logger.info(
                    "Emergency %s inherited room %s from %s",
                    entry.ticket_code,
                    target_doctor_id,
                    predecessor.ticket_code,
                )
                return entry
            fallback_reason = f"fallback: room {target_doctor_id} claim failed"

        active_entries = self.repo.list_active_entries()
        busy_doctor_ids = {
            active.doctor_id for active in active_entries if active.doctor_id is not None
        }
        # On fallback (no valid predecessor room), prefer a free Emergency bay before other rooms.
        free_doctors = [doctor for doctor in doctors if doctor.id not in busy_doctor_ids]
        ordered_free = sorted(
            free_doctors,
            key=lambda d: (0 if "emergency" in d.name.lower() else 1, d.id),
        )
        for doctor in ordered_free:
            if self.repo.claim(entry.id, doctor.id, now):
                self.repo.add_event(
                    entry.id,
                    EventType.CALLED,
                    Status.WAITING,
                    Status.CALLED,
                    doctor.id,
                    now,
                    detail=(fallback_reason or "auto-routed emergency")[:64],
                )
                logger.info(
                    "Emergency %s auto-routed to free doctor %s (%s)",
                    entry.ticket_code,
                    doctor.id,
                    fallback_reason,
                )
                return entry

        active_doctor_ids = {doctor.id for doctor in doctors}
        called_entries = [
            active
            for active in active_entries
            if active.status == Status.CALLED.value
            and active.doctor_id in active_doctor_ids
            and active.triage_level != int(TriageLevel.EMERGENCY)
        ]
        if not called_entries:
            return entry
        preempted = max(
            called_entries,
            key=lambda item: (item.triage_level, item.called_at or now, item.id),
        )
        doctor_id = preempted.doctor_id
        if doctor_id is None:
            return entry
        assert_transition(Status.CALLED, Status.WAITING)
        self.repo.release_called(preempted, now)
        self.repo.add_event(
            preempted.id,
            EventType.PREEMPTED,
            Status.CALLED,
            Status.WAITING,
            doctor_id,
            now,
            detail=f"preempted by {entry.ticket_code}"[:64],
        )
        if self.repo.claim(entry.id, doctor_id, now):
            self.repo.add_event(
                entry.id,
                EventType.CALLED,
                Status.WAITING,
                Status.CALLED,
                doctor_id,
                now,
                detail=(fallback_reason or "auto-routed emergency")[:64],
            )
            logger.info(
                "Emergency %s preempted %s in doctor %s",
                entry.ticket_code,
                preempted.ticket_code,
                doctor_id,
            )
        return entry

    def call_next(self, doctor_id: int):
        """FR-04: expire stale calls, then atomically assign the next waiter."""
        self.expire_called(self.clock())
        doctor = self.repo.get_doctor(doctor_id)
        if doctor is None or not doctor.is_active:
            error = NotFound(f"Doctor {doctor_id} not found")
            logger.warning("Queue request rejected: %s", error)
            raise error
        if self.repo.doctor_active_entry(doctor_id):
            error = DoctorBusy(f"Doctor {doctor_id} already has a patient")
            logger.warning("Queue request rejected: %s", error)
            raise error
        for _ in range(CLAIM_RETRIES):
            candidate = pick_next(self.repo.list_waiting(), self.clock(), self.aging_minutes)
            if candidate is None:
                error = QueueEmpty("No patients waiting")
                logger.warning("Queue request rejected: %s", error)
                raise error
            now = self.clock()
            try:
                claimed = self.repo.claim(candidate.id, doctor_id, now)
                if claimed:
                    self.repo.add_event(
                        candidate.id,
                        EventType.CALLED,
                        Status.WAITING,
                        Status.CALLED,
                        doctor_id,
                        now,
                    )
                    self.session.commit()
                    logger.info(
                        "Queue entry %s called by doctor %s", candidate.ticket_code, doctor_id
                    )
                    return self.repo.get_entry(candidate.id)
            except IntegrityError as exc:
                self.session.rollback()
                if self.repo.doctor_active_entry(
                    doctor_id
                ) is not None or "uq_active_doctor_entry" in str(exc):
                    error = DoctorBusy(f"Doctor {doctor_id} already has a patient")
                    logger.warning("Queue request rejected: %s", error)
                    raise error from exc
                raise
            self.session.rollback()
            if self.repo.doctor_active_entry(doctor_id):
                error = DoctorBusy(f"Doctor {doctor_id} already has a patient")
                logger.warning("Queue request rejected: %s", error)
                raise error
        error = QueueEmpty("Could not claim a patient, try again")
        logger.warning("Queue request rejected: %s", error)
        raise error

    def list_waiting(self) -> list[QueueEntry]:
        """FR-03/FR-14: return waiting entries in effective-priority FIFO order."""
        remaining = list(self.repo.list_waiting())
        ordered: list[QueueEntry] = []
        now = self.clock()
        while (entry := pick_next(remaining, now, self.aging_minutes)) is not None:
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
        active_by_doctor = {
            entry.doctor_id: entry
            for entry in self.repo.list_active_entries()
            if entry.doctor_id is not None
        }
        return [(doctor, active_by_doctor.get(doctor.id)) for doctor in self.repo.list_doctors()]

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
                "detail": getattr(event, "detail", None),
                "occurred_at": event.occurred_at,
            }
            for event in self.repo.list_events(limit)
        ]

    def get_entry(self, entry_id: int) -> QueueEntry:
        """Return one entry or raise NotFound."""
        entry = self.repo.get_entry(entry_id)
        if entry is None:
            raise NotFound(f"Entry {entry_id} not found")
        return entry

    def entry_page(self, **filters: Any) -> tuple[list[QueueEntry], int]:
        """Return a filtered page of queue history from the repository."""
        return self.repo.list_entry_page(**filters)

    def entry_events(self, entry_id: int):
        """Return one entry's chronological append-only event timeline."""
        return self.repo.list_events_for_entry(entry_id)

    def event_page(self, **filters: Any) -> tuple[list[Any], int]:
        """Return a filtered page of append-only queue events."""
        return self.repo.list_event_page(**filters)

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

    def override_priority(self, entry_id: int, triage: TriageLevel):
        """Admin override: reprioritise a waiting ticket and append an audit event."""
        entry = self.get_entry(entry_id)
        if entry.status != Status.WAITING.value:
            raise InvalidTransition("Only waiting entries can be reprioritised")
        new_level = int(triage)
        if entry.triage_level == new_level:
            return entry
        old_level = entry.triage_level
        entry.triage_level = new_level
        now = self.clock()
        self.repo.add_event(
            entry.id,
            EventType.PRIORITY_CHANGED,
            Status.WAITING,
            Status.WAITING,
            None,
            now,
            detail=f"triage {old_level}->{new_level}",
        )
        if new_level == int(TriageLevel.EMERGENCY):
            self._auto_route_emergency(entry, now)
        self.session.commit()
        self.session.refresh(entry)
        logger.info(
            "Queue entry %s priority changed %s -> %s",
            entry.ticket_code,
            old_level,
            new_level,
        )
        return entry

    def start(self, entry_id: int):
        """Move a called entry into service."""
        return self._move(entry_id, Status.IN_SERVICE, EventType.STARTED)

    def complete(self, entry_id: int):
        """Complete a patient currently in service, then auto-route any waiting emergency."""
        entry = self._move(entry_id, Status.COMPLETED, EventType.COMPLETED)
        if entry.doctor_id is not None:
            self._auto_route_waiting_emergency(entry.doctor_id, self.clock())
        return entry

    def no_show(self, entry_id: int):
        """Mark a called patient as a no-show, then auto-route any waiting emergency."""
        entry = self._move(entry_id, Status.NO_SHOW, EventType.NO_SHOW)
        if entry.doctor_id is not None:
            self._auto_route_waiting_emergency(entry.doctor_id, self.clock())
        return entry

    def _auto_route_waiting_emergency(self, doctor_id: int, now: datetime) -> None:
        """Assign the oldest waiting genuine emergency to a newly freed on-duty doctor."""
        doctor = self.repo.get_doctor(doctor_id)
        if (
            doctor is None
            or not doctor.is_active
            or self.repo.doctor_active_entry(doctor_id) is not None
        ):
            return
        emergencies = [
            item
            for item in self.repo.list_waiting()
            if item.triage_level == int(TriageLevel.EMERGENCY)
        ]
        if not emergencies:
            return
        next_emergency = min(emergencies, key=lambda item: (item.arrived_at, item.id))
        if self.repo.claim(next_emergency.id, doctor_id, now):
            self.repo.add_event(
                next_emergency.id,
                EventType.CALLED,
                Status.WAITING,
                Status.CALLED,
                doctor_id,
                now,
                detail="auto-routed emergency",
            )
            self.session.commit()
            logger.info(
                "Waiting emergency %s auto-routed to freed doctor %s",
                next_emergency.ticket_code,
                doctor_id,
            )

    def expire_called(
        self, now: datetime | None = None, *, preserve_emergencies: bool = False
    ) -> int:
        """FR-13: expire CALLED entries strictly older than the configured grace period."""
        current_time = self.clock() if now is None else now
        cutoff = current_time - timedelta(minutes=self.grace_minutes)
        expired = self.repo.list_expired_called(
            cutoff, preserve_emergencies=preserve_emergencies
        )
        for entry in expired:
            self._move(entry.id, Status.NO_SHOW, EventType.NO_SHOW, now=current_time)
        return len(expired)

    def cancel(self, entry_id: int):
        """Cancel an entry that is still waiting."""
        return self._move(entry_id, Status.CANCELLED, EventType.CANCELLED)

    def add_doctor(self, name: str) -> Doctor:
        """Create an active doctor record and commit."""
        doctor = self.repo.add_doctor(name)
        self.session.commit()
        logger.info("Doctor %s (%s) added", doctor.id, doctor.name)
        return doctor

    def set_doctor_active(self, doctor_id: int, is_active: bool) -> Doctor:
        """Toggle whether a doctor is on duty and available to call waiting patients."""
        doctor = self.repo.set_doctor_active(doctor_id, is_active)
        if doctor is None:
            error = NotFound(f"Doctor {doctor_id} not found")
            logger.warning("Queue request rejected: %s", error)
            raise error
        self.session.commit()
        logger.info("Doctor %s active status set to %s", doctor.id, is_active)
        return doctor

    def _move(self, entry_id: int, new: Status, event: EventType, now: datetime | None = None):
        """Validate a lifecycle transition, append its event, and commit."""
        entry = self.repo.get_entry(entry_id)
        if entry is None:
            error = NotFound(f"Entry {entry_id} not found")
            logger.warning("Queue request rejected: %s", error)
            raise error
        current = Status(entry.status)
        try:
            assert_transition(current, new)
        except Exception:
            logger.warning("Queue transition rejected: %s -> %s", current, new)
            raise
        occurred_at = self.clock() if now is None else now
        self.repo.set_status(entry, new, occurred_at)
        self.repo.add_event(entry.id, event, current, new, entry.doctor_id, occurred_at)
        self.session.commit()
        logger.info("Queue entry %s transitioned %s -> %s", entry.ticket_code, current, new)
        return entry
