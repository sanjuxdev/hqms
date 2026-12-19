# 06 · Queue entry state machine

Implementation: `app/domain.py` (`ALLOWED`, `assert_transition`) and
`app/services/queue_service.py`.

```mermaid
stateDiagram-v2
    [*] --> WAITING: register (ARRIVED)
    WAITING --> CALLED: call_next / auto-route (CALLED)
    WAITING --> CANCELLED: cancel (CANCELLED)
    WAITING --> WAITING: priority override (PRIORITY_CHANGED)
    CALLED --> IN_SERVICE: start (STARTED)
    CALLED --> NO_SHOW: no_show / grace timeout (NO_SHOW)
    CALLED --> WAITING: emergency preemption (PREEMPTED)
    IN_SERVICE --> COMPLETED: complete (COMPLETED)
    COMPLETED --> [*]
    NO_SHOW --> [*]
    CANCELLED --> [*]
```

`CALLED -> WAITING` exists only for emergency room preemption: the service
clears `doctor_id`, `called_at`, `started_at` and `completed_at`, returns the
entry to the waiting queue, and appends a `PREEMPTED` queue event with the
previous status as `from_status` and `WAITING` as `to_status`. Public lifecycle
endpoints do not expose this transition directly.

```mermaid
sequenceDiagram
  participant K as Kiosk/SPA
  participant S as QueueService
  participant DB as Database
  K->>S: register(EMERGENCY, auto_route=true)
  S->>DB: insert patient, entry (WAITING), ARRIVED event
  S->>S: find predecessor room / free doctor
  alt room has occupant
    S->>DB: occupant status = WAITING, clear doctor/timestamps
    S->>DB: append PREEMPTED event (preempted by E-xxx)
  end
  S->>DB: claim emergency (CALLED, doctor_id)
  S->>DB: append CALLED event (inherited from / auto-routed)
  S->>DB: commit
  S-->>K: 201 EntryOut (CALLED + doctor_id)
```

All timestamps are stored as naive UTC. Queue events are append-only and the
repository exposes no update/delete path for them.
