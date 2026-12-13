"""SQLAlchemy models for anonymised queue operations."""

import uuid
from datetime import date, datetime

from sqlalchemy import (
    CheckConstraint,
    Computed,
    Date,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class Patient(Base):
    """Synthetic, anonymous patient record with only triage and creation data."""

    __tablename__ = "patients"
    __table_args__ = (
        CheckConstraint("triage_level BETWEEN 1 AND 3", name="ck_patient_triage"),
    )

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    triage_level: Mapped[int]
    created_at: Mapped[datetime]


class Doctor(Base):
    """Clinic doctor or room identifier."""

    __tablename__ = "doctors"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(50))
    is_active: Mapped[bool] = mapped_column(default=True)


class QueueEntry(Base):
    """A single queue visit and its lifecycle timestamps."""

    __tablename__ = "queue_entries"
    __table_args__ = (
        CheckConstraint("triage_level BETWEEN 1 AND 3", name="ck_entry_triage"),
        CheckConstraint(
            "status IN ('WAITING','CALLED','IN_SERVICE','COMPLETED','NO_SHOW','CANCELLED')",
            name="ck_entry_status",
        ),
        Index("ix_entry_next", "status", "triage_level", "arrived_at"),
        Index("ix_entry_arrived_at", "arrived_at"),
        Index("ix_entry_patient_id", "patient_id"),
        Index(
            "uq_active_doctor_entry",
            "doctor_id",
            unique=True,
            sqlite_where=text("status IN ('CALLED', 'IN_SERVICE')"),
            postgresql_where=text("status IN ('CALLED', 'IN_SERVICE')"),
        ),
        UniqueConstraint("ticket_code", "arrival_day", name="uq_ticket_code_day"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    patient_id: Mapped[str] = mapped_column(ForeignKey("patients.id"))
    ticket_code: Mapped[str] = mapped_column(String(10))
    triage_level: Mapped[int]
    status: Mapped[str] = mapped_column(String(12), default="WAITING")
    doctor_id: Mapped[int | None] = mapped_column(ForeignKey("doctors.id"), nullable=True)
    arrived_at: Mapped[datetime]
    arrival_day: Mapped[str] = mapped_column(
        String(10), Computed("date(arrived_at)", persisted=True)
    )
    called_at: Mapped[datetime | None] = mapped_column(nullable=True, default=None)
    started_at: Mapped[datetime | None] = mapped_column(nullable=True, default=None)
    completed_at: Mapped[datetime | None] = mapped_column(nullable=True, default=None)
    events: Mapped[list["QueueEvent"]] = relationship(back_populates="entry")


class QueueEvent(Base):
    """Append-only event recording one queue lifecycle transition."""

    __tablename__ = "queue_events"
    __table_args__ = (
        Index("ix_event_entry_id", "entry_id"),
        Index("ix_event_occurred_at", "occurred_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    entry_id: Mapped[int] = mapped_column(ForeignKey("queue_entries.id"))
    event_type: Mapped[str] = mapped_column(String(12))
    from_status: Mapped[str | None] = mapped_column(String(12), nullable=True)
    to_status: Mapped[str] = mapped_column(String(12))
    doctor_id: Mapped[int | None] = mapped_column(ForeignKey("doctors.id"), nullable=True)
    occurred_at: Mapped[datetime]
    entry: Mapped["QueueEntry"] = relationship(back_populates="events")


class TicketCounter(Base):
    """Atomic per-prefix, per-day sequence counter for ticket generation."""

    __tablename__ = "ticket_counters"

    prefix: Mapped[str] = mapped_column(String(4), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    last_value: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
