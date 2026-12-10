# Phase 1: Data Layer (Enums, Models, Repository)

**Goal:** persist patients, doctors, queue entries and the append-only event log.
**Prerequisite:** GATE 0 passed. **Sprint 1.**

## Tasks

### 1. `app/enums.py`
```python
from enum import Enum, IntEnum

class TriageLevel(IntEnum):
    EMERGENCY = 1
    URGENT = 2
    ROUTINE = 3

class Status(str, Enum):
    WAITING = "WAITING"
    CALLED = "CALLED"
    IN_SERVICE = "IN_SERVICE"
    COMPLETED = "COMPLETED"
    NO_SHOW = "NO_SHOW"
    CANCELLED = "CANCELLED"

class EventType(str, Enum):
    ARRIVED = "ARRIVED"
    CALLED = "CALLED"
    STARTED = "STARTED"
    COMPLETED = "COMPLETED"
    NO_SHOW = "NO_SHOW"
    CANCELLED = "CANCELLED"
```

### 2. `app/database.py`
```python
from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker
from app.config import settings

class Base(DeclarativeBase):
    pass

connect_args = {"check_same_thread": False} if settings.db_url.startswith("sqlite") else {}
engine = create_engine(settings.db_url, connect_args=connect_args)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
```

### 3. `app/models.py` (SQLAlchemy 2.0 style)
```python
import uuid
from datetime import datetime
from sqlalchemy import CheckConstraint, ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base

class Patient(Base):
    __tablename__ = "patients"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    triage_level: Mapped[int]
    created_at: Mapped[datetime]

class Doctor(Base):
    __tablename__ = "doctors"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(50))
    is_active: Mapped[bool] = mapped_column(default=True)

class QueueEntry(Base):
    __tablename__ = "queue_entries"
    __table_args__ = (
        CheckConstraint(
            "status IN ('WAITING','CALLED','IN_SERVICE','COMPLETED','NO_SHOW','CANCELLED')",
            name="ck_entry_status",
        ),
        Index("ix_entry_next", "status", "triage_level", "arrived_at"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    patient_id: Mapped[str] = mapped_column(ForeignKey("patients.id"))
    ticket_code: Mapped[str] = mapped_column(String(10), unique=True)
    triage_level: Mapped[int]
    status: Mapped[str] = mapped_column(String(12), default="WAITING")
    doctor_id: Mapped[int | None] = mapped_column(ForeignKey("doctors.id"), nullable=True)
    arrived_at: Mapped[datetime]
    called_at: Mapped[datetime | None] = None
    started_at: Mapped[datetime | None] = None
    completed_at: Mapped[datetime | None] = None
    events: Mapped[list["QueueEvent"]] = relationship(back_populates="entry")

class QueueEvent(Base):
    __tablename__ = "queue_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    entry_id: Mapped[int] = mapped_column(ForeignKey("queue_entries.id"))
    event_type: Mapped[str] = mapped_column(String(12))
    from_status: Mapped[str | None] = mapped_column(String(12), nullable=True)
    to_status: Mapped[str] = mapped_column(String(12))
    doctor_id: Mapped[int | None] = mapped_column(ForeignKey("doctors.id"), nullable=True)
    occurred_at: Mapped[datetime]
    entry: Mapped["QueueEntry"] = relationship(back_populates="events")
```
Add `Base.metadata.create_all(engine)` in a `init_db()` helper called at app startup.

### 4. `app/repositories.py`
`QueueRepository(session)` with methods:
- `add_patient(triage, now) -> Patient`
- `add_entry(patient_id, ticket_code, triage, now) -> QueueEntry`
- `get_entry(entry_id) -> QueueEntry | None`
- `list_waiting() -> list[QueueEntry]` (unordered; ordering is domain logic)
- `count_prefix_today(prefix, day) -> int`
- `add_event(entry_id, event_type, from_status, to_status, doctor_id, now)`
- `list_events(limit)`
- `add_doctor(name)`, `list_doctors()`, `doctor_active_entry(doctor_id)`

**Rule:** the repository has **no** update or delete method for events. Add a test that asserts this (`not hasattr(repo, "delete_event")`).

## Tests to write (`tests/integration/test_repository.py`)

| Test | Checks | Req |
|---|---|---|
| `test_add_patient_stores_no_pii` | Patient columns are only id, triage_level, created_at | NFR-03 |
| `test_add_entry_defaults_waiting` | status WAITING, times null | FR-01 |
| `test_ticket_code_unique` | duplicate code raises IntegrityError | FR-02 |
| `test_invalid_status_rejected` | CHECK constraint blocks "FOO" | FR-09 |
| `test_event_persisted_with_timestamp` | event round-trips | FR-10 |
| `test_events_are_append_only` | repo has no delete/update for events | FR-10 |
| `test_list_waiting_excludes_other_statuses` | only WAITING returned | FR-03 |
| `test_foreign_key_requires_patient` | entry with bad patient id fails (enable `PRAGMA foreign_keys=ON` for SQLite) | NFR-02 |

## GATE 1

- [ ] All Phase 0 and Phase 1 tests pass (`pytest`)
- [ ] `ruff check .` clean
- [ ] Coverage of `app/repositories.py` at least 90%
- [ ] `DATA_MODEL.md` matches the real tables
- [ ] Tables are created from a clean DB with one command
- [ ] `git tag phase-1-pass`

## Portfolio evidence
ERD (class/data design), first sprint review notes.
