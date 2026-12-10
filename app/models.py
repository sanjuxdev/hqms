"""SQLAlchemy models for anonymised queue operations."""

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, Computed, ForeignKey, Index, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class Patient(Base):
    """Synthetic, anonymous patient record with only triage and creation data."""

    __tablename__ = "patients"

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
        CheckConstraint(
            "status IN ('WAITING','CALLED','IN_SERVICE','COMPLETED','NO_SHOW','CANCELLED')",
            name="ck_entry_status",
        ),
        Index("ix_entry_next", "status", "triage_level", "arrived_at"),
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

    id: Mapped[int] = mapped_column(primary_key=True)
    entry_id: Mapped[int] = mapped_column(ForeignKey("queue_entries.id"))
    event_type: Mapped[str] = mapped_column(String(12))
    from_status: Mapped[str | None] = mapped_column(String(12), nullable=True)
    to_status: Mapped[str] = mapped_column(String(12))
    doctor_id: Mapped[int | None] = mapped_column(ForeignKey("doctors.id"), nullable=True)
    occurred_at: Mapped[datetime]
    entry: Mapped["QueueEntry"] = relationship(back_populates="events")
