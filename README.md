# Vita HealthCare — Hospital Queue Management System (HQMS)

<p align="center">
  <strong>Full-stack hospital operations platform with an editorial web experience, interactive 5-floor Live 3D hospital twin, real-time triage queue engine, floor-scoped Auto Simulation, role-based staff consoles, and animated analytics.</strong>
</p>

<p align="center">
  <img alt="React 19" src="https://img.shields.io/badge/React-TypeScript-18181b?style=flat-square" />
  <img alt="Three.js" src="https://img.shields.io/badge/Live%203D-Three.js-16a34a?style=flat-square" />
  <img alt="FastAPI" src="https://img.shields.io/badge/Backend-FastAPI-0f766e?style=flat-square" />
  <img alt="PostgreSQL" src="https://img.shields.io/badge/Database-PostgreSQL%20%2F%20SQLite-334155?style=flat-square" />
  <img alt="Tests" src="https://img.shields.io/badge/Frontend%20Tests-112%20Passing-16a34a?style=flat-square" />
</p>

---

## Project Walkthrough Video

> **Demo video placeholder:** Drop your recorded walkthrough at `docs/media/demo.mp4` (or paste a YouTube/Loom/GitHub release link here) to embed it directly on GitHub.

---

## Highlights

### Editorial Public & Patient Experience
- **Welcome landing page (`/welcome`)** with Instrument Serif + Inter typography, pastel gradient hero, custom Indian historical medical sketches, marquee specialist showcase, services grid, and patient reviews.
- **Inline Sign In / Sign Up modal** with clickable dev demo role chips, animated field-fill flashes, and smooth zoom-in sign-out curtain returning cleanly to `/welcome`.
- **Full 124-specialist directory (`/all-specialists`)**, **Services catalog (`/services`)**, **Patient Dashboard (`/patient/dashboard`)**, **Live Queue Tracker (`/patient/track-queue`)**, and a balanced **3×3 Book Appointment flow (`/patient/book-appointment`)**.
- **Motion polish** across buttons, cards, modals, and navigation — GPU-composited (`transform`/`opacity`), hover-gated for pointer devices, and fully respecting `prefers-reduced-motion`.

### Interactive 5-Floor Live 3D Hospital Twin (`/live`)
- **62 clinical suites across 5 floors** rendered in Three.js inside a virtual campus world (sky dome, clouds, boulevard, visitor parking lot, courtyard fountain, helipad, ambulance bay, and **Vita HealthCare** exterior signage).
- **Building & Cutaway modes** with hover highlight bands, click-to-zoom into any floor (`F1`–`F5`), crisp 2-line room title plaques, live occupancy lighting, and animated consultation doors where `IN_SERVICE` patients step inside.
- **Clickable 3D ticket badges** floating above seated patients open an in-place quick-action modal (priority override, call to room, cancel, or jump directly to `/queue?ticket=...`).
- **Page-friendly scrolling:** plain wheel scrolls the page right over the 3D canvas; `Ctrl`/`⌘` + scroll (or toggling **3D Zoom**) zooms the camera.

### Admin-Only Floor-Scoped Auto Simulation
- Floating **Auto Simulation** push-button built **inside** the Live 3D viewport (visible exclusively to `ADMIN`):
  - **Left-click outside (`All Floors`)** simulates patient flow across all 5 floors.
  - **Left-click on a floor (`F1`–`F5`)** scopes arrivals and routing strictly to that floor.
  - **Right-click** opens the **Simulation Log** popover with arrival time, ticket code, **Emergency / Urgent / Regular** badge, room, symptom, `1×`/`2×`/`4×` speed selector (default `2×`), **Reset**, and a **Full history →** link to `/simulation`.
- **Seamless refresh recovery:** active runs persist in `sessionStorage` and auto-resume from the next step after a page refresh, while background no-show expiry preserves active `EMERGENCY` patients.
- **Emergency room inheritance:** incoming emergencies automatically inherit the room of the most recent patient and log exact Live 3D room codes and titles.

### Staff Operations, Analytics & Governance
- **Role-based workspaces** for `ADMIN`, `RECEPTIONIST`, `DOCTOR`, `VIEWER`, and `PATIENT`.
- **Animated Analytics (`/analytics`)** with live count-up serif KPIs, gradient `BarChart` wait times, smooth `AreaChart` arrivals vs. completions, donut completion ratio, and priority-share progress bars with frosted tooltips.
- **Operator-friendly Audit Log (`/audit`)** translating internal event codes and tags into plain-language `Action`, `Status change`, `Room`, and `Summary` entries with append-only drawers.
- **Doctors & Rooms (`/doctors`)** with 62-suite canonical seeding and PostgreSQL serial sequence drift protection (`setval`).
- **Resilient SPA routing** with stale dynamic-chunk auto-recovery and `RouteErrorBoundary`.

---

## Architecture

```text
Browser (React 19 + TypeScript + Vite + Three.js + Recharts)
        │  Same-origin HTTP (HttpOnly session cookie + CSRF) + SSE
  ┌─────▼──────────────────┐
  │  app/api/              │  FastAPI routers, Pydantic v2 validation, error envelopes
  ├────────────────────────┤
  │  app/services/         │  Queue, Auto-Sim, Auth, Doctor Directory, Analytics, Settings
  ├────────────────────────┤
  │  app/domain.py         │  Pure Python state machine & effective priority ordering
  ├────────────────────────┤
  │  app/repositories.py   │  SQLAlchemy 2.x queries & atomic conditional updates
  ├────────────────────────┤
  │  app/models.py         │  ORM schema + Alembic migrations (SQLite / PostgreSQL)
  └────────────────────────┘
```

| Layer | Technology |
|---|---|
| Frontend | React, TypeScript, Vite, TanStack Query, React Router, Three.js, Recharts, Lucide Icons |
| Backend | Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2.x, Alembic, pandas |
| Database | PostgreSQL (Supabase-ready with RLS & immutability triggers) or SQLite (zero-setup default) |
| Auth & Security | Argon2 password hashing, HttpOnly cookies, CSRF header, rate limiting, RBAC, CSP headers |
| Testing | Vitest + Testing Library (`112` tests), pytest integration & unit suites |

---

## Quick Start

```bash
cd hqms

# 1. Backend environment
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

# 2. Apply database migrations (SQLite default, or set HQMS_DB_URL for PostgreSQL)
alembic upgrade head

# 3. Build frontend SPA into frontend/dist
(cd frontend && npm ci && npm run build)

# 4. Run development server with seeded demo accounts
HQMS_DEV=1 uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Open **http://127.0.0.1:8000** (API docs at **http://127.0.0.1:8000/docs**).

### Development Demo Accounts (`HQMS_DEV=1`)

| Role | Username | Access |
|---|---|---|
| Administrator | `admin` | Full access, Live 3D Auto Simulation, Analytics, Audit Log, Users, Settings |
| Receptionist | `reception` | Live Queue, Token Generation, Doctors, Departments, Live 3D view |
| Doctor | `doctor1` | Assigned Doctor Console, Live 3D view |
| Viewer | `viewer` | Read-only Live 3D, Dashboard, Analytics, Audit Log |

Default dev password: `hqms-demo-1234` (override via `HQMS_DEMO_PASSWORD`).

---

## Verification & Testing

```bash
# Frontend: typecheck, production build, and unit tests
(cd frontend && npm run build && npm run test)

# Backend: integration and unit tests
pytest -q tests/integration/test_queue_service.py \
          tests/integration/test_emergency_auto_route.py \
          tests/integration/test_health.py \
          tests/integration/test_simulation_tracking.py

# Lint
ruff check .
```

Latest verified results:
- **Frontend build:** `tsc -b && vite build` passed (`0` errors)
- **Frontend tests:** `27/27` files, `112/112` tests passed
- **Backend integration tests:** `40/40` passed

---

## Configuration

Copy `.env.example` to `.env` (never commit `.env`).

| Variable | Default | Purpose |
|---|---|---|
| `HQMS_DB_URL` | `sqlite:///./hqms.db` | Database connection URL (`postgresql+psycopg://...` for Postgres/Supabase) |
| `HQMS_DEV` | `0` | Enable dev seeding & demo credential chips when `1` |
| `HQMS_GRACE_MINUTES` | `10` | Grace window before non-emergency `CALLED` tickets expire |
| `HQMS_AGING_MINUTES` | `60` | Anti-starvation promotion window for `ROUTINE` tickets |
| `HQMS_AUTH_MODE` | `local` | `local` (Argon2) or `supabase` (server-side PKCE OAuth) |
| `HQMS_COOKIE_SECURE` | `0` | Set to `1` behind HTTPS in production |
| `HQMS_SESSION_TTL_DAYS` | `30` | Session cookie lifetime |
| `HQMS_LOGIN_RATE_LIMIT` | `5` | Failed login attempts allowed per window |

---

## Docker Deployment

```bash
docker build -t vita-hqms .
docker run --rm -p 8000:8000 \
  -e HQMS_DB_URL='postgresql+psycopg://...' \
  -e HQMS_COOKIE_SECURE=1 \
  -e HQMS_AUTH_MODE=local \
  vita-hqms
```

The multi-stage `Dockerfile` builds `frontend/dist` with Node 22, packages it with the Python 3.12 runtime, runs `alembic upgrade head`, and serves the SPA, API, and Live 3D view from port `8000`.

---

## Project Structure

```text
hqms/
├── alembic/              # Database migrations (baseline, auth, simulation, RLS, triggers)
├── app/
│   ├── api/              # FastAPI routes (auth, queue, doctors, stats, audit, users, settings)
│   ├── services/         # Business logic (queue, auto_sim, doctor_directory, auth, analytics)
│   ├── domain.py         # Pure priority & state-machine rules
│   ├── models.py         # SQLAlchemy ORM models
│   └── repositories.py   # Database queries & atomic claiming
├── docs/                 # Architecture, API spec, data model, design docs, deployment guide
├── frontend/
│   ├── public/images/    # Runtime sketches, doctor portraits, service engravings
│   └── src/
│       ├── app/          # AppShell, router (with stale-chunk recovery), route guards
│       ├── auth/         # AuthProvider & sign-out curtain transition
│       ├── design/       # Design tokens, editorial themes, reusable UI primitives
│       └── features/     # Welcome, Booking, Patient, Live 3D, Auto-Sim, Analytics, Audit, Admin
├── scripts/              # History & synthetic data seeding scripts
└── tests/                # Unit & integration test suites
```

---

## Documentation

- [docs/API_SPEC.md](docs/API_SPEC.md) — Endpoint specifications
- [docs/DATA_MODEL.md](docs/DATA_MODEL.md) — Schema & state machine
- [docs/DEPLOY.md](docs/DEPLOY.md) — Production deployment notes
- [docs/RESEARCH_AND_BLUEPRINT.md](docs/RESEARCH_AND_BLUEPRINT.md) — System design notes
- [docs/design/README.md](docs/design/README.md) — Design tokens, wireframes, and 3D camera specs

---

## Security Notes

- Secrets belong only in `.env` or your hosting platform's secret store — never commit `.env`.
- All staff endpoints enforce server-side session cookies, CSRF validation, and RBAC capabilities.
- `queue_events` is append-only to preserve a trustworthy audit trail.
