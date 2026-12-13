"""Database access for queue data; event records are intentionally append-only."""

from datetime import date, datetime, time, timedelta

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.enums import EventType, Status
from app.models import Doctor, Patient, QueueEntry, QueueEvent, TicketCounter


class QueueRepository:
    """Encapsulate SQL queries used by queue services."""

    def __init__(self, session: Session) -> None:
        self.session = session

    def add_patient(self, triage: int, now: datetime) -> Patient:
        """Create an anonymised patient record."""
        patient = Patient(triage_level=int(triage), created_at=now)
        self.session.add(patient)
        self.session.flush()
        return patient

    def add_entry(
        self, patient_id: str, ticket_code: str, triage: int, now: datetime
    ) -> QueueEntry:
        """Create a WAITING queue entry for an existing patient."""
        entry = QueueEntry(
            patient_id=patient_id,
            ticket_code=ticket_code,
            triage_level=int(triage),
            status=Status.WAITING.value,
            arrived_at=now,
        )
        self.session.add(entry)
        self.session.flush()
        return entry

    def get_entry(self, entry_id: int) -> QueueEntry | None:
        """Return one queue entry by identifier, if present."""
        return self.session.get(QueueEntry, entry_id)

    def list_waiting(self) -> list[QueueEntry]:
        """Return entries still waiting; priority ordering belongs to domain logic."""
        statement = select(QueueEntry).where(QueueEntry.status == Status.WAITING.value)
        return list(self.session.scalars(statement).all())

    def list_entries(self) -> list[QueueEntry]:
        """Return queue entries for administrative analytics calculations."""
        return list(self.session.scalars(select(QueueEntry)).all())

    def list_expired_called(self, cutoff: datetime) -> list[QueueEntry]:
        """Return called tickets older than the strict no-show grace cutoff."""
        statement = select(QueueEntry).where(
            QueueEntry.status == Status.CALLED.value,
            QueueEntry.called_at < cutoff,
        )
        return list(self.session.scalars(statement).all())

    def count_prefix_today(self, prefix: str, day: date) -> int:
        """Count ticket codes for one triage prefix and naive-UTC calendar day."""
        start = datetime.combine(day, time.min)
        end = start + timedelta(days=1)
        statement = select(QueueEntry.id).where(
            QueueEntry.ticket_code.like(f"{prefix}-%"),
            QueueEntry.arrived_at >= start,
            QueueEntry.arrived_at < end,
        )
        return len(self.session.scalars(statement).all())

    def next_ticket_number(self, prefix: str, day: date) -> int:
        """Atomically increment and return the daily ticket sequence for a prefix."""
        dialect = self.session.get_bind().dialect.name
        insert_fn = pg_insert if dialect == "postgresql" else sqlite_insert
        stmt = (
            insert_fn(TicketCounter)
            .values(prefix=prefix, day=day, last_value=1)
            .on_conflict_do_update(
                index_elements=["prefix", "day"],
                set_={"last_value": TicketCounter.last_value + 1},
            )
            .returning(TicketCounter.last_value)
        )
        return int(self.session.execute(stmt).scalar_one())

    def add_event(
        self,
        entry_id: int,
        event_type: EventType | str,
        from_status: Status | str | None,
        to_status: Status | str,
        doctor_id: int | None,
        now: datetime,
    ) -> QueueEvent:
        """Append a timestamped lifecycle event; no mutation methods are exposed."""
        event = QueueEvent(
            entry_id=entry_id,
            event_type=event_type.value if isinstance(event_type, EventType) else event_type,
            from_status=(
                from_status.value if isinstance(from_status, Status) else from_status
            ),
            to_status=to_status.value if isinstance(to_status, Status) else to_status,
            doctor_id=doctor_id,
            occurred_at=now,
        )
        self.session.add(event)
        self.session.flush()
        return event

    def list_events(self, limit: int = 100) -> list[QueueEvent]:
        """List the newest audit events, bounded to a non-negative limit."""
        statement = select(QueueEvent).order_by(QueueEvent.id.desc()).limit(max(0, limit))
        return list(self.session.scalars(statement).all())

    def add_doctor(self, name: str) -> Doctor:
        """Create a doctor record."""
        doctor = Doctor(name=name, is_active=True)
        self.session.add(doctor)
        self.session.flush()
        return doctor

    def get_doctor(self, doctor_id: int) -> Doctor | None:
        """Return one doctor by identifier, if present."""
        return self.session.get(Doctor, doctor_id)

    def list_doctors(self) -> list[Doctor]:
        """List all configured doctors in identifier order."""
        statement = select(Doctor).order_by(Doctor.id)
        return list(self.session.scalars(statement).all())

    def doctor_active_entry(self, doctor_id: int) -> QueueEntry | None:
        """Return a doctor's CALLED or IN_SERVICE entry, if any."""
        statement = select(QueueEntry).where(
            QueueEntry.doctor_id == doctor_id,
            QueueEntry.status.in_([Status.CALLED.value, Status.IN_SERVICE.value]),
        )
        return self.session.scalars(statement).first()

    def list_active_entries(self) -> list[QueueEntry]:
        """Return entries currently called or receiving service."""
        statement = select(QueueEntry).where(
            QueueEntry.status.in_([Status.CALLED.value, Status.IN_SERVICE.value])
        )
        return list(self.session.scalars(statement).all())

    def claim(self, entry_id: int, doctor_id: int, now: datetime) -> bool:
        """Atomically claim a waiting ticket only if the doctor remains free."""
        active_doctor_entry = (
            select(QueueEntry.id)
            .where(
                QueueEntry.doctor_id == doctor_id,
                QueueEntry.status.in_([Status.CALLED.value, Status.IN_SERVICE.value]),
            )
            .exists()
        )
        result = self.session.execute(
            update(QueueEntry)
            .where(
                QueueEntry.id == entry_id,
                QueueEntry.status == Status.WAITING.value,
                ~active_doctor_entry,
            )
            .values(
                status=Status.CALLED.value,
                doctor_id=doctor_id,
                called_at=now,
            )
            .execution_options(synchronize_session="fetch")
        )
        return result.rowcount == 1

    def set_status(self, entry: QueueEntry, new: Status, now: datetime) -> None:
        """Set a valid new state and its corresponding lifecycle timestamp."""
        entry.status = new.value
        if new is Status.IN_SERVICE:
            entry.started_at = now
        elif new is Status.COMPLETED:
            entry.completed_at = now
