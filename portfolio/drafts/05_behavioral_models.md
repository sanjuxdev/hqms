# 5. Behavioural / Flow Models

## 1. State Machine (Queue Entry)

From `docs/DATA_MODEL.md`:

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

Any transition not shown raises `InvalidTransition`.

## 2. Activity Flow: Call Next

```mermaid
flowchart TD
    A[Doctor presses Call next] --> B{Doctor active?}
    B -- No --> X1[404 Not found]
    B -- Yes --> C{Doctor already has a patient?}
    C -- Yes --> X2[409 Doctor busy]
    C -- No --> D[Expire stale CALLED entries]
    D --> E[Load waiting entries]
    E --> F{Any waiting?}
    F -- No --> X3[404 Queue empty]
    F -- Yes --> G[pick_next by triage then arrival then id]
    G --> H{Atomic claim succeeded?}
    H -- No --> E
    H -- Yes --> I[Set CALLED, log event]
    I --> J[Display updates via SSE]
    J --> K[Return entry to doctor]
```

## 3. Sequence Diagram: Registration

```mermaid
sequenceDiagram
    participant K as Kiosk
    participant A as API
    participant S as QueueService
    participant R as Repository
    participant D as Database
    
    K->>A: POST /api/patients {triage_level}
    A->>S: register(triage)
    S->>R: add_patient(triage, now)
    R->>D: INSERT INTO patients
    D-->>R: patient_id
    S->>R: count_prefix_today(prefix, today)
    R->>D: SELECT COUNT(*) ...
    D-->>R: sequence
    S->>R: add_entry(patient_id, ticket_code, triage, now)
    R->>D: INSERT INTO queue_entries
    S->>R: add_event(entry_id, ARRIVED, ...)
    R->>D: INSERT INTO queue_events
    S->>D: COMMIT
    S-->>A: entry
    A-->>K: 201 {ticket_code, ...}
```
