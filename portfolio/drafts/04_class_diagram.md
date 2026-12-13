# 4. Class Diagram

## Diagram

```mermaid
classDiagram
    class TriageLevel { <<enumeration>> EMERGENCY; URGENT; ROUTINE }
    class Status { <<enumeration>> WAITING; CALLED; IN_SERVICE; COMPLETED; NO_SHOW; CANCELLED }
    class EventType { <<enumeration>> ARRIVED; CALLED; STARTED; COMPLETED; NO_SHOW; CANCELLED }
    
    class Patient {
        +str id
        +int triage_level
        +datetime created_at
    }
    class Doctor {
        +int id
        +str name
        +bool is_active
    }
    class QueueEntry {
        +int id
        +str patient_id
        +str ticket_code
        +int triage_level
        +str status
        +int doctor_id
        +datetime arrived_at
        +datetime called_at
        +datetime started_at
        +datetime completed_at
    }
    class QueueEvent {
        +int id
        +int entry_id
        +str event_type
        +str from_status
        +str to_status
        +int doctor_id
        +datetime occurred_at
    }
    
    class QueueService {
        +register(triage) QueueEntry
        +call_next(doctor_id) QueueEntry
        +start(entry_id) QueueEntry
        +complete(entry_id) QueueEntry
        +no_show(entry_id) QueueEntry
        +cancel(entry_id) QueueEntry
        +expire_called(now) int
        +snapshot() dict
    }
    class AnalyticsService {
        +summary(entries) dict
        +hourly(entries) list
        +throughput(entries) dict
    }
    class QueueRepository {
        +add_patient(triage, now) Patient
        +add_entry(patient_id, ticket_code, triage, now) QueueEntry
        +claim(entry_id, doctor_id, now) bool
        +list_waiting() list
        +add_event(...) QueueEvent
        +get_entry(id) QueueEntry
    }
    class Domain {
        <<module>>
        +pick_next(waiting, now, aging_minutes) QueueEntry
        +assert_transition(current, new) void
        +format_ticket(triage, seq) str
    }

    Patient "1" --> "*" QueueEntry : has visits
    Doctor "0..1" --> "*" QueueEntry : serves
    QueueEntry "1" --> "1..*" QueueEvent : logs
    QueueService --> QueueRepository : uses
    QueueService ..> Domain : calls
    AnalyticsService ..> QueueEntry : analyses
```

## Design Principles Applied

| Class | Principle | Reason |
|---|---|---|
| `Domain` | Single Responsibility | Contains only pure priority and state rules; no I/O |
| `QueueService` | Dependency Inversion | Receives `Session` and `clock` as constructor arguments |
| `QueueRepository` | Repository Pattern | Encapsulates all SQLAlchemy queries; service never sees ORM |
| `QueueEvent` | Immutability | No update/delete methods exposed; append-only audit trail |

## Why `Domain` is Separate

`app/domain.py` has no imports from SQLAlchemy, FastAPI, or any I/O library. This makes the priority rule (`pick_next`) and state machine (`ALLOWED`, `assert_transition`) trivially unit-testable with deterministic fake times. Tests run in microseconds with no database setup.
