# Architecture

## Style: layered monolith

```
Browser (kiosk / console / display)
        | HTTP + SSE
API layer         app/api/*.py            routing, validation, HTTP error mapping
Service layer     app/services/*.py       use cases, transactions, event logging
Domain            app/domain.py           pure rules: state machine, priority
Repository layer  app/repositories.py     all SQLAlchemy queries
Models            app/models.py           ORM tables
Database          SQLite (file) / PostgreSQL
```

Dependency direction is downward only. `domain.py` imports nothing from the project.

## Folder structure

```
hqms/
  app/
    __init__.py
    main.py              FastAPI app, router registration, static files
    config.py            settings (DB URL, grace period, aging minutes)
    database.py          engine, SessionLocal, Base, get_db dependency
    enums.py             TriageLevel, Status, EventType
    errors.py            domain exceptions
    domain.py            ALLOWED transitions, pick_next, ticket prefix
    models.py            Patient, Doctor, QueueEntry, QueueEvent
    schemas.py           Pydantic request/response models
    repositories.py      QueueRepository
    synthetic.py         synthetic traffic generator
    services/
      queue_service.py   QueueService
      analytics_service.py
    api/
      patients.py  queue.py  doctors.py  stats.py  stream.py
    static/
      kiosk.html  console.html  display.html  dashboard.html
      css/app.css  js/common.js
  scripts/seed.py
  tests/
    conftest.py
    unit/  integration/  e2e/
  docs/  phases/  portfolio/
  requirements.txt
  pytest.ini
  ruff.toml
  .gitignore
```

## Key design decisions (use these in your reports)

| Decision | Reason | Trade-off |
|---|---|---|
| Layered monolith | One deployable, easy to demo and test | Less scalable than microservices (not needed here) |
| Pure `domain.py` | Rules unit-tested with no DB, fast and deterministic | Needs a mapping step from ORM objects |
| Append-only `queue_events` | Single source of truth for analytics and audit | Slightly more storage |
| Atomic conditional UPDATE for claiming | Prevents double-calling without heavy locking | Needs retry on lost race |
| Injected clock | Deterministic wait-time tests | Extra constructor argument |
| SSE over WebSockets | One-way updates, plain HTTP, simpler | Not bidirectional (not needed) |
| SQLite first | Zero setup | Limited write concurrency; PostgreSQL swap is a config change |
| Anonymised patients | Removes health-data privacy risk | Cannot show names on display; tickets only |

## Cross-cutting
- **Config:** environment variables with defaults in `config.py` (`HQMS_DB_URL`, `HQMS_GRACE_MINUTES=10`, `HQMS_AGING_MINUTES=60`).
- **Errors:** domain exceptions mapped to HTTP: `NotFound` 404, `InvalidTransition` 409, `DoctorBusy` 409, `QueueEmpty` 404 with code `QUEUE_EMPTY`, validation 422.
- **Logging:** standard `logging`, one line per state change with ticket code and doctor.
- **Time:** naive UTC everywhere; the browser converts for display.
