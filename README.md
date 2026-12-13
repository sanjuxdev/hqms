# Hospital Queue Management System (HQMS)

A triage-priority patient queue with a live waiting-room display, doctor console,
and an analytics dashboard. Built as a software engineering portfolio project
demonstrating a layered monolith, test-driven development, and event-driven analytics.

**Stack:** Python 3.11+, FastAPI, SQLAlchemy 2.x, SQLite (PostgreSQL-ready),
pandas, vanilla HTML/JS + Chart.js, pytest.

---

## Quick start

```bash
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload
# open http://127.0.0.1:8000/docs
```

Then open the four UI pages in separate browser tabs:

| Page | URL | Who uses it |
|---|---|---|
| Kiosk | http://127.0.0.1:8000/kiosk.html | Receptionist — registers patients |
| Console | http://127.0.0.1:8000/console.html | Doctor — calls, starts, completes |
| Display | http://127.0.0.1:8000/display.html | Waiting room screen (SSE live updates) |
| Dashboard | http://127.0.0.1:8000/dashboard.html | Admin analytics |

API documentation: http://127.0.0.1:8000/docs

---

## Run tests

```bash
pytest -q                          # all 92 tests
pytest --cov=app --cov-report=term-missing   # 96% combined coverage
ruff check .                       # lint (zero issues)
```

Seed synthetic data for the dashboard demo:

```bash
HQMS_DEV=1 PYTHONPATH=. python scripts/seed.py --count 300 --seed 42
```

---

## Architecture

```
Browser (kiosk / console / display / dashboard)
        │  HTTP + SSE
  ┌─────▼──────────────┐
  │  api/   routers    │  routing, validation, HTTP error mapping
  ├────────────────────┤
  │  services/         │  use cases, transactions, event logging
  ├────────────────────┤
  │  domain.py         │  pure Python: state machine, priority sort
  ├────────────────────┤
  │  repositories.py   │  all SQLAlchemy queries
  ├────────────────────┤
  │  models.py         │  ORM tables
  └────────────────────┘
        │
  SQLite (default) or PostgreSQL (set HQMS_DB_URL)
```

**Key design decisions:**

| Decision | Reason |
|---|---|
| Pure `domain.py` | Priority and state-machine rules unit-tested with no DB setup |
| Atomic conditional UPDATE for claiming | Prevents double-calling without application locks |
| Append-only `queue_events` | Single source of truth for analytics and audit |
| Injected clock | Deterministic wait-time tests with fake timestamps |
| SSE over WebSockets | One-way display updates, plain HTTP, no library overhead |
| Anonymised patients | No PII stored; ticket codes only |
| SQLite default | Zero setup; PostgreSQL swap is one env-var change |

---

## Configuration

| Variable | Default | Description |
|---|---|---|
| `HQMS_DB_URL` | `sqlite:///./hqms.db` | SQLAlchemy connection string |
| `HQMS_GRACE_MINUTES` | `10` | Minutes before a CALLED entry auto-expires to NO_SHOW |
| `HQMS_AGING_MINUTES` | `60` | Minutes before a ROUTINE entry is treated as URGENT (anti-starvation) |
| `HQMS_DEV` | `0` | Set to `1` to enable the synthetic-data demo endpoint |

---

## Known limitations

- **No authentication or roles.** Anyone with network access can register patients or
  call next. Adding OAuth2/JWT is the documented next step.
- **Single queue.** All doctors share one queue. Multi-department support would
  require a `department` column and separate queues.
- **SQLite write concurrency.** Under 50+ simultaneous writers, SQLite serialises
  writes even with WAL mode. The load test measures combined p95 at 160 ms (well
  under the 300 ms gate), but very high concurrency needs PostgreSQL.
- **In-process SSE.** Display updates are pushed by the same uvicorn process. A
  load balancer with multiple workers needs a Redis pub/sub layer.
- **Polling DB for snapshots.** The display polls `/api/queue/snapshot` as an SSE
  fallback. A production deployment would use a real message bus.
- **No SMS or external notifications.** Patients must watch the display; there is no
  push notification for called tickets.

---

## Phases completed

| Phase | Description | Tag |
|---|---|---|
| 0 | Scaffold, health check, CI | `phase-0-pass` |
| 1 | SQLAlchemy models and repository | `phase-1-pass` |
| 2 | Queue domain rules and service | `phase-2-pass` |
| 3 | REST API | `phase-3-pass` |
| 4 | Frontend (kiosk, console, display) | `phase-4-pass` |
| 5 | Live analytics and SSE | `phase-5-pass` |
| 6 | Hardening (concurrency, load test, failure injection) | `phase-6-pass` |
| 7 | Release, documentation, portfolio | `v1.0` |

---

## Demo

See `docs/DEMO.md` for a step-by-step 5-minute demo script.

## Portfolio

See `portfolio/PORTFOLIO_GUIDE.md` and `portfolio/drafts/` for all 12 portfolio items.

## Docs

| File | Contents |
|---|---|
| `docs/REQUIREMENTS.md` | FR/NFR with IDs used by tests |
| `docs/ARCHITECTURE.md` | Layer diagram, design decisions |
| `docs/DATA_MODEL.md` | Tables, ERD, state machine |
| `docs/API_SPEC.md` | Every endpoint with examples |
| `docs/TESTING_STRATEGY.md` | Test pyramid, gate rules, traceability |
| `docs/TRACEABILITY.md` | Requirement → test matrix |
| `docs/DEFECTS.md` | Defect log with root causes and fixes |
| `docs/LOAD_RESULTS.md` | Load test results (p50/p95) |
| `docs/DEMO.md` | 5-minute demo script |
| `docs/UAT.md` | User acceptance test checklist |
