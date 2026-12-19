"""SQLAlchemy models for anonymised queue operations."""

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Computed,
    Date,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    false,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class Patient(Base):
    """Synthetic, anonymous patient record with only triage and creation data."""

    __tablename__ = "patients"
    __table_args__ = (CheckConstraint("triage_level BETWEEN 1 AND 3", name="ck_patient_triage"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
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
        CheckConstraint(
            "patient_gender IN ('FEMALE','MALE','OTHER')",
            name="ck_entry_patient_gender",
        ),
        Index("ix_entry_next", "status", "triage_level", "arrived_at"),
        Index("ix_entry_arrived_at", "arrived_at"),
        Index("ix_entry_patient_id", "patient_id"),
        Index("ix_entry_is_simulation", "is_simulation"),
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
    patient_gender: Mapped[str] = mapped_column(
        String(8), nullable=False, default="OTHER", server_default="OTHER"
    )
    is_simulation: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=false()
    )
    source: Mapped[str | None] = mapped_column(String(64), nullable=True, default=None)
    status: Mapped[str] = mapped_column(String(12), default="WAITING")
    doctor_id: Mapped[int | None] = mapped_column(ForeignKey("doctors.id"), nullable=True)
    arrived_at: Mapped[datetime]
    arrival_day: Mapped[str] = mapped_column(
        String(10), Computed("date(arrived_at)", persisted=True)
    )
    called_at: Mapped[datetime | None] = mapped_column(nullable=True, default=None)
    started_at: Mapped[datetime | None] = mapped_column(nullable=True, default=None)
    completed_at: Mapped[datetime | None] = mapped_column(nullable=True, default=None)
    patient: Mapped["Patient"] = relationship(lazy="joined")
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
    event_type: Mapped[str] = mapped_column(String(24))
    from_status: Mapped[str | None] = mapped_column(String(12), nullable=True)
    to_status: Mapped[str] = mapped_column(String(12))
    doctor_id: Mapped[int | None] = mapped_column(ForeignKey("doctors.id"), nullable=True)
    detail: Mapped[str | None] = mapped_column(String(64), nullable=True)
    occurred_at: Mapped[datetime]
    entry: Mapped["QueueEntry"] = relationship(back_populates="events")


class TicketCounter(Base):
    """Atomic per-prefix, per-day sequence counter for ticket generation."""

    __tablename__ = "ticket_counters"

    prefix: Mapped[str] = mapped_column(String(4), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    last_value: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class SimulationRun(Base):
    """Aggregate summary of a saved simulation run without patient-level data."""

    __tablename__ = "simulation_runs"
    __table_args__ = (
        CheckConstraint("simulated_minutes >= 0", name="ck_sim_run_minutes"),
        Index("ix_sim_runs_scenario_created", "scenario", "created_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    scenario: Mapped[str] = mapped_column(String(32), nullable=False)
    seed: Mapped[int] = mapped_column(Integer, nullable=False)
    simulated_minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    final_virtual_time: Mapped[datetime] = mapped_column(nullable=False)
    metrics: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(nullable=False)


class User(Base):
    """Staff account mapped to a role and optional doctor record.

    Staff emails are the only personal data in the schema and are synthetic in
    development. No patient-identifying fields exist here.
    """

    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(
            "role IN ('ADMIN','RECEPTIONIST','DOCTOR','VIEWER','PATIENT')",
            name="ck_user_role",
        ),
        Index("ix_users_role", "role"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    auth_subject: Mapped[str | None] = mapped_column(String(128), unique=True, nullable=True)
    username: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    email: Mapped[str | None] = mapped_column(String(255), unique=True, nullable=True)
    password_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    role: Mapped[str] = mapped_column(String(16), nullable=False)
    doctor_id: Mapped[int | None] = mapped_column(ForeignKey("doctors.id"), nullable=True)
    is_active: Mapped[bool] = mapped_column(default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(nullable=False)
    last_login_at: Mapped[datetime | None] = mapped_column(nullable=True)


class UserSession(Base):
    """Server-side session record storing only hashed cookie tokens."""

    __tablename__ = "sessions"
    __table_args__ = (
        Index("ix_sessions_token_hash", "token_hash", unique=True),
        Index("ix_sessions_expires_at", "expires_at"),
        Index("ix_sessions_user_id", "user_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), nullable=False)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    csrf_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(nullable=False)
    last_seen_at: Mapped[datetime] = mapped_column(nullable=False)
    expires_at: Mapped[datetime] = mapped_column(nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(nullable=True)


class AuthEvent(Base):
    """Append-only authentication and account-management audit event."""

    __tablename__ = "auth_events"
    __table_args__ = (
        Index("ix_auth_events_occurred_at", "occurred_at"),
        Index("ix_auth_events_type", "event_type"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    event_type: Mapped[str] = mapped_column(String(32), nullable=False)
    actor_user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    target_user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    detail: Mapped[str | None] = mapped_column(String(512), nullable=True)
    occurred_at: Mapped[datetime] = mapped_column(nullable=False)


class AppSetting(Base):
    """Runtime operational setting stored as JSON with an audit actor."""

    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[Any] = mapped_column(JSON, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(nullable=False)
    updated_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
