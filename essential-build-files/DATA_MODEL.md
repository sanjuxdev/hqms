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
        string ticket_code UK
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
- `queue_entries.ticket_code` UNIQUE.
- `queue_entries.status` limited to enum values (CHECK constraint).
- A doctor has at most one entry in CALLED or IN_SERVICE (enforced in service; add a partial unique index in PostgreSQL).
- `queue_events` has no UPDATE/DELETE code path.
- Index on `(status, triage_level, arrived_at)` for the "next patient" query.

## Metrics derived from events (Phase 5)
- Wait time = `started_at - arrived_at`
- Call delay = `called_at - arrived_at`
- Service time = `completed_at - started_at`
- Throughput = completed entries per hour
- No-show rate = NO_SHOW / (NO_SHOW + COMPLETED)
