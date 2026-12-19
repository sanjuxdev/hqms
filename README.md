# Hospital Queue Management System (HQMS)

A triage-priority patient queue with a live waiting-room display, doctor console,
and an analytics dashboard. Built as a software engineering portfolio project
demonstrating a layered monolith, test-driven development, and event-driven analytics.

**Stack:** Python 3.11+, FastAPI, SQLAlchemy 2.x, SQLite (PostgreSQL-ready),
pandas, Vite + React + TypeScript + Tailwind + Three.js (staff SPA),
dependency-free HTML/JS for kiosk and display, pytest + Vitest.

---

## Quick start

```bash
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
alembic upgrade head                                # apply schema migrations to the existing DB
(cd frontend && npm ci && npm run build)            # builds the staff SPA into frontend/dist
HQMS_DEV=1 uvicorn app.main:app --reload             # seeds synthetic demo staff only in dev
# open http://127.0.0.1:8000
```

With `HQMS_DEV=1`, synthetic demo accounts are seeded on first start
(`admin`, `reception`, `doctor1`, `viewer`; password `hqms-demo-1234` or
`HQMS_DEMO_PASSWORD`). Change the password from the user menu after first sign-in.

| Page | URL | Who uses it |
|---|---|---|
| Staff SPA | http://127.0.0.1:8000/ | Admin, reception, doctor, viewer (login required) |
| Kiosk | http://127.0.0.1:8000/kiosk.html | Reception — public check-in, ticket codes only |
| Waiting display | http://127.0.0.1:8000/display.html | Waiting-room TV (public, SSE live updates) |
| Doctor console (legacy) | http://127.0.0.1:8000/console.html | Dependency-free fallback console |
| Simulation lab (legacy 3D) | http://127.0.0.1:8000/legacy-3d | Dev-only Three.js + simulation panel |

Roles: `ADMIN` (all), `RECEPTIONIST` (register/cancel/live queue),
`DOCTOR` (own room console only), `VIEWER` (read-only analytics/audit).
Authentication is server-mediated with an HttpOnly session cookie + CSRF token;
the browser never receives a Supabase key. In `HQMS_AUTH_MODE=supabase`, the
login page adds a server-side PKCE Google flow.

Run frontend checks:

```bash
cd frontend && npm run typecheck && npm run test && npm run build
```

API documentation: http://127.0.0.1:8000/docs

---

## Run tests

```bash
pytest -q                          # backend suite
pytest --cov=app --cov-report=term-missing   # 96% combined coverage
ruff check .                       # lint (zero issues)
```

Seed synthetic data for the dashboard demo:

```bash
HQMS_DEV=1 PYTHONPATH=. python scripts/seed.py --count 300 --seed 42
```

Backfill realistic multi-week history (rooms, staff, ticket counters, events,
sign-ins) for a populated dashboard and analytics view:

```bash
PYTHONPATH=. python scripts/seed_history.py --days 45 --visits 72 --seed 17
```

The history script is idempotent per clinic day, skips Sundays, and only writes
anonymous synthetic timestamps. Re-running it never duplicates or reuses a
ticket code.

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
| `HQMS_DEV` | `0` | Set to `1` to enable dev endpoints and seed synthetic demo staff |
| `HQMS_AUTH_MODE` | `local` | `local` (Argon2 passwords) or `supabase` (server-side PKCE OAuth) |
| `HQMS_COOKIE_SECURE` | `0` | Set to `1` behind HTTPS in production |
| `HQMS_SESSION_TTL_DAYS` | `30` | Session lifetime |
| `HQMS_LOGIN_RATE_LIMIT` | `5` | Failed login attempts allowed per window |
| `HQMS_KIOSK_KEY` | unset | Optional shared header key for public kiosk registration |
| `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` | unset | Server-only Supabase credentials (never shipped to the browser) |

---

## Known limitations

- **Single-process rate limiting and SSE.** Login throttling and SSE fan-out live in
  the uvicorn process; multi-worker deployments need shared storage (Redis).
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

---

## Docker deployment

```bash
docker build -t hqms .
docker run --rm -p 8000:8000 \
  -e HQMS_DB_URL='postgresql+psycopg://...' \
  -e HQMS_COOKIE_SECURE=1 \
  -e HQMS_AUTH_MODE=local \
  hqms
```

The multi-stage image builds the React SPA with Node 22, copies `frontend/dist`
into a Python 3.12 runtime, runs `alembic upgrade head`, and serves the SPA, API,
kiosk, and display from one process on port 8000. The healthcheck probes
`/api/health`. Supply secrets through your platform's environment/secret store,
never by committing `.env`.

## PostgreSQL / Supabase setup

1. Copy `.env.example` to `.env` and set `HQMS_DB_URL` (and optionally `HQMS_TEST_DB_URL` for PostgreSQL integration tests):
   ```bash
   cp .env.example .env
   ```
   Leave `HQMS_DB_URL` unset to fall back to local SQLite (`sqlite:///./hqms.db`).
2. Apply migrations (including RLS, role lockdown, and `queue_events` immutability triggers):
   ```bash
   alembic upgrade head
   ```
3. Run the PostgreSQL integration suite against `HQMS_TEST_DB_URL`:
   ```bash
   pytest -m postgres
   ```
