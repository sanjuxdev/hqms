# Data Model

## ERD

```mermaid
erDiagram
    PATIENT ||--o{ QUEUE_ENTRY : "has visits"
    DOCTOR  ||--o{ QUEUE_ENTRY : "serves"
    QUEUE_ENTRY ||--|{ QUEUE_EVENT : "logs"
    DOCTOR  ||--o{ QUEUE_EVENT : "performs"

    PATIENT {
        string id PK "uuid4, anonymised"
        int triage_level
        datetime created_at
    }
    DOCTOR {
        int id PK
        string name "display name e.g. Dr. Room 1"
        bool is_active
    }
    QUEUE_ENTRY {
        int id PK
        string patient_id FK
        string ticket_code UK "within arrival_day"
        int triage_level
        string status
        int doctor_id FK "nullable"
        datetime arrived_at
        datetime called_at "nullable"
        datetime started_at "nullable"
        datetime completed_at "nullable"
    }
    QUEUE_EVENT {
        int id PK
        int entry_id FK
        string event_type
        string from_status "nullable"
        string to_status
        int doctor_id FK "nullable"
        datetime occurred_at
    }
    TICKET_COUNTER {
        string prefix PK
        date day PK
        int last_value
    }
```

## Enumerations
- `TriageLevel`: EMERGENCY=1, URGENT=2, ROUTINE=3 (lower number = higher priority)
- `Status`: WAITING, CALLED, IN_SERVICE, COMPLETED, NO_SHOW, CANCELLED
- `EventType`: ARRIVED, CALLED, STARTED, COMPLETED, NO_SHOW, CANCELLED

## State machine

```mermaid
stateDiagram-v2
    [*] --> WAITING: register
    WAITING --> CALLED: call_next
    WAITING --> CANCELLED: cancel
    CALLED --> IN_SERVICE: start
    CALLED --> NO_SHOW: no_show / grace timeout
    IN_SERVICE --> COMPLETED: complete
    COMPLETED --> [*]
    NO_SHOW --> [*]
    CANCELLED --> [*]
```

Anything not drawn is illegal and raises `InvalidTransition` (FR-09).

## Constraints
- `queue_entries.ticket_code` is unique within its `arrival_day`; FR-02 defines a daily sequence that restarts on a new naive-UTC day. SQLite enforces this with the persisted generated `arrival_day` and composite unique constraint on `(ticket_code, arrival_day)`.
- `queue_entries.status` limited to enum values (CHECK constraint).
- `patients.triage_level` and `queue_entries.triage_level` limited to `1..3` (`BETWEEN 1 AND 3` CHECK constraints).
- A doctor has at most one entry in `CALLED` or `IN_SERVICE`, enforced in service and at the database level via the partial unique index `uq_active_doctor_entry` on `queue_entries(doctor_id) WHERE status IN ('CALLED', 'IN_SERVICE')` (SQLite and PostgreSQL).
- `ticket_counters` (`prefix`, `day`, `last_value`) provides atomic per-day ticket sequencing via `INSERT ... ON CONFLICT DO UPDATE ... RETURNING`.
- `queue_events` has no UPDATE/DELETE code path.
- Indexes: `ix_entry_next` on `(status, triage_level, arrived_at)`, `ix_entry_arrived_at` on `(arrived_at)`, `ix_entry_patient_id` on `(patient_id)`, `ix_event_entry_id` on `(entry_id)`, and `ix_event_occurred_at` on `(occurred_at)`.
- SQLite connections enable `PRAGMA foreign_keys=ON` alongside WAL mode and `busy_timeout=10000`.
- Alembic manages PostgreSQL schema migrations (`alembic/`), while `Base.metadata.create_all` remains for SQLite, tests, and simulations.

## Implemented schema notes

The current SQLAlchemy schema uses the columns shown above. `Patient` contains only `id`, `triage_level`, and `created_at`; no patient names, phone numbers, or identifiers are stored. `QueueEntry.ticket_code` is unique within an arrival day, `status` has a database CHECK constraint, and the `ix_entry_next` index covers `(status, triage_level, arrived_at)`. The generated `arrival_day` supports daily sequence uniqueness. Queue events are inserted through `QueueRepository.add_event`; the repository intentionally provides no update/delete methods. `app.database.init_db()` imports the model metadata and creates all tables on a clean configured database.

## Metrics derived from events (Phase 5)
- Wait time = `started_at - arrived_at`
- Call delay = `called_at - arrived_at`
- Service time = `completed_at - started_at`
- Throughput = completed entries per hour
- No-show rate = NO_SHOW / (NO_SHOW + COMPLETED)
