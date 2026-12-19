# Data Model

## ERD

```mermaid
erDiagram
    PATIENT ||--o{ QUEUE_ENTRY : "has visits"
    DOCTOR  ||--o{ QUEUE_ENTRY : "serves"
    QUEUE_ENTRY ||--|{ QUEUE_EVENT : "logs"
    DOCTOR  ||--o{ QUEUE_EVENT : "performs"
    DOCTOR  ||--o{ USER : "linked to"
    USER    ||--o{ SESSION : "opens"
    USER    ||--o{ AUTH_EVENT : "acts in"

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
        string patient_gender "FEMALE|MALE|OTHER synthetic avatar label"
        bool is_simulation "auto-simulated arrival flag"
        string source "nullable origin tag e.g. sim:session-id"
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
    SIMULATION_RUN {
        int id PK
        string scenario "ScenarioName (<=32)"
        int seed
        int simulated_minutes ">= 0"
        datetime final_virtual_time "naive UTC"
        json metrics "aggregate AnalyticsService summary"
        datetime created_at "naive UTC"
    }
    USER {
        string id PK "uuid4"
        string auth_subject UK "nullable Supabase subject"
        string username UK
        string email UK "nullable synthetic staff work email"
        string password_hash "nullable Argon2id"
        string role "ADMIN|RECEPTIONIST|DOCTOR|VIEWER|PATIENT"
        int doctor_id FK "nullable, required for DOCTOR"
        bool is_active
        datetime created_at "naive UTC"
        datetime last_login_at "nullable, naive UTC"
    }
    SESSION {
        string id PK "uuid4"
        string user_id FK
        string token_hash UK "SHA-256 of opaque cookie token"
        string csrf_hash "SHA-256 of CSRF token"
        datetime created_at "naive UTC"
        datetime last_seen_at "naive UTC"
        datetime expires_at "naive UTC"
        datetime revoked_at "nullable, naive UTC"
    }
    AUTH_EVENT {
        int id PK
        string event_type "<=32 chars"
        string actor_user_id FK "nullable"
        string target_user_id FK "nullable"
        string detail "nullable, <=512 chars"
        datetime occurred_at "naive UTC"
    }
    APP_SETTING {
        string key PK "<=64 chars"
        json value
        datetime updated_at "naive UTC"
        string updated_by FK "nullable"
    }
```

## Enumerations
- `TriageLevel`: EMERGENCY=1, URGENT=2, ROUTINE=3 (lower number = higher priority)
- `Status`: WAITING, CALLED, IN_SERVICE, COMPLETED, NO_SHOW, CANCELLED
- `EventType`: ARRIVED, CALLED, STARTED, COMPLETED, NO_SHOW, CANCELLED, PRIORITY_CHANGED, PREEMPTED
- `ScenarioName`: `opd_day`, `surge`, `staffing`, `no_show_aging`, `full_day`
- `SimulationMode`: `autoplay`, `manual`, `mixed`
- `SimActionType`: `add_patient`, `add_doctor`, `remove_doctor`, `call_next`, `start`, `complete`, `no_show`

## State machine

```mermaid
stateDiagram-v2
    [*] --> WAITING: register
    WAITING --> CALLED: call_next
    WAITING --> CANCELLED: cancel
    CALLED --> IN_SERVICE: start
    CALLED --> NO_SHOW: no_show / grace timeout
    CALLED --> WAITING: emergency preemption (PREEMPTED event)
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
- `queue_entries.patient_gender` is a synthetic avatar label limited to `FEMALE`, `MALE`, or `OTHER` (`ck_entry_patient_gender`, default `OTHER`). It exists only to choose a generic decorative character in Live 3D, is not a real patient attribute, and exposes no identifiers; existing rows are backfilled deterministically from their anonymous patient UUID.
- `queue_entries.is_simulation` (default `false`, indexed via `ix_entry_is_simulation`) marks entries created by the automated simulation so they stay statistically separable from real traffic; `queue_entries.source` stores the origin tag written on the arrival event (`sim:<session-id>`) and is `NULL` for real patients. The Alembic revision `b2c3d4e5f6a7` backfills both columns from existing `ARRIVED` events whose `detail` starts with `sim:`. The public `POST /api/patients` response excludes both fields; queue history, audit, and CSV endpoints expose them.
- A doctor has at most one entry in `CALLED` or `IN_SERVICE`, enforced in service and at the database level via the partial unique index `uq_active_doctor_entry` on `queue_entries(doctor_id) WHERE status IN ('CALLED', 'IN_SERVICE')` (SQLite and PostgreSQL).
- `ticket_counters` (`prefix`, `day`, `last_value`) provides atomic per-day ticket sequencing via `INSERT ... ON CONFLICT DO UPDATE ... RETURNING`.
- `queue_events.detail` records safe audit context (up to 64 characters): for
  example `triage 3->1` on a `PRIORITY_CHANGED` event, `inherited from E-001` on
  an auto-routed `CALLED` event, and `preempted by E-001` on a `PREEMPTED` event.
  `event_type` is up to 24 characters to include `PRIORITY_CHANGED` and
  `PREEMPTED`; earlier lifecycle values are unchanged.
- **Emergency auto-routing & preemption**: `POST /api/patients` may set
  `auto_route: true` for an `EMERGENCY`. The service inherits the most recent
  active room (or falls back to a free active doctor / a `CALLED` occupant),
  returning any preempted `CALLED` or `IN_SERVICE` occupant to `WAITING` (clearing
  `doctor_id` and lifecycle timestamps) and appending a `PREEMPTED` event from the
  previous status to `WAITING`. `CALLED -> WAITING` exists in `app/domain.py`
  solely for this preemption path; it is not accepted from public lifecycle
  endpoints. If no room can be claimed the emergency remains `WAITING` and is
  selected first by priority.
- **Priority selection**: `pick_next` orders by effective triage level (aging
  promotes over full `aging_minutes` intervals, capped at Emergency), then
  genuine Emergency ahead of aged-up non-emergency at the same effective level,
  then `arrived_at`, then `id`.
- `queue_events` has no UPDATE/DELETE code path (and PostgreSQL triggers `trg_queue_events_no_update`, `trg_queue_events_no_delete`, `trg_queue_events_no_truncate` enforce immutability).
- `simulation_runs` stores saved aggregate simulation summaries (`scenario` up to 32 chars, `seed`, `simulated_minutes`, naive-UTC `final_virtual_time`, JSON `metrics`, naive-UTC `created_at`), with CHECK constraint `ck_sim_run_minutes` (`simulated_minutes >= 0`).
- `users` stores staff and PII-free patient accounts. `users.role` is constrained
  to `ADMIN`, `RECEPTIONIST`, `DOCTOR`, `VIEWER`, `PATIENT`; `username`, `email`,
  and `auth_subject` are unique when present. `PATIENT` accounts are created by
  the public `/api/auth/register` endpoint with no email or personal fields and
  hold no staff capabilities. Staff email is synthetic in development; no
  patient-identifying columns exist.
- `sessions` stores only SHA-256 hashes of the opaque session token and CSRF
  token; raw cookie values are never persisted. Sessions expire after
  `HQMS_SESSION_TTL_DAYS` (default 30) and are revoked on logout, password
  change, disablement, or admin force sign-out.
- `auth_events` is append-only. PostgreSQL triggers
  `trg_auth_events_no_update`, `trg_auth_events_no_delete`, and
  `trg_auth_events_no_truncate` reject mutation, and the repository exposes no
  update/delete operations. Events are retained for
  `HQMS_AUTH_EVENT_RETENTION_DAYS` (default 365).
- `app_settings` holds validated runtime values (`clinic_name`,
  `display_message`, `display_chime`, `grace_minutes`, `aging_minutes`) keyed by
  setting name with an audited `updated_by` reference.
- Indexes: `ix_entry_next` on `(status, triage_level, arrived_at)`, `ix_entry_arrived_at` on `(arrived_at)`, `ix_entry_patient_id` on `(patient_id)`, `ix_event_entry_id` on `(entry_id)`, `ix_event_occurred_at` on `(occurred_at)`, `ix_sim_runs_scenario_created` on `(scenario, created_at)`, `ix_users_role` on `(role)`, `ix_sessions_token_hash` (unique), `ix_sessions_expires_at`, `ix_sessions_user_id`, `ix_auth_events_occurred_at`, and `ix_auth_events_type`.
- SQLite connections enable `PRAGMA foreign_keys=ON` alongside WAL mode and `busy_timeout=10000`.
- Alembic manages PostgreSQL schema migrations (`alembic/`), while `Base.metadata.create_all` remains for SQLite, tests, and simulations.

## Implemented schema notes

The current SQLAlchemy schema uses the columns shown above. `Patient` contains only `id`, `triage_level`, and `created_at`; no patient names, phone numbers, or identifiers are stored. `QueueEntry.patient_gender` is a synthetic per-visit avatar label for generic Live 3D waiting-room characters; it is never shown on public boards. `QueueEntry.is_simulation` / `QueueEntry.source` make automated-simulation arrivals traceable and statistically separable without any patient data. `QueueEntry.ticket_code` is unique within an arrival day, `status` has a database CHECK constraint, and the `ix_entry_next` index covers `(status, triage_level, arrived_at)`. The generated `arrival_day` supports daily sequence uniqueness. Queue events are inserted through `QueueRepository.add_event`; the repository intentionally provides no update/delete methods. `SimulationRun` (`simulation_runs`) records only aggregate scenario/seed/metrics snapshots via `QueueRepository.add_simulation_run`. `app.database.init_db()` imports the model metadata and creates all tables on a clean configured database.

## Simulation Isolation, Privacy & PostgreSQL RLS

- **Isolated in-memory simulation databases**: Each live simulation session creates its own ephemeral in-memory SQLite engine (`sqlite://` with `StaticPool`, `PRAGMA foreign_keys=ON`, initialized via `Base.metadata.create_all`) and a deterministic `VirtualClock` starting at `2026-01-12T08:00:00` (naive UTC). Simulation traffic runs the real `QueueService` and domain rules solely against that per-session in-memory database, **never writing `patients`, `doctors`, `queue_entries`, `queue_events`, or `ticket_counters` rows into the main database (`HQMS_DB_URL`)**. When a session resets, expires after idle TTL, or closes, its SQLite engine is disposed.
- **Zero-PII aggregate persistence (`simulation_runs`)**: Explicit `POST /api/sim/sessions/{id}/save` persists only `scenario`, `seed`, `simulated_minutes`, `final_virtual_time`, `metrics` (from `AnalyticsService.summary()`), and `created_at` to `simulation_runs` in the main database—containing no patient-level or ticket-level rows.
- **PostgreSQL Row-Level Security (RLS) & role lockdown**: Migrations `c9d1e2f3a4b5`, `d4e5f6a7b8c9`, and `e5f6a7b8c9d0` enable Row-Level Security (`ALTER TABLE public.<table_name> ENABLE ROW LEVEL SECURITY`) with **zero permissive policies** on all `public` tables—including `public.simulation_runs`, `public.users`, `public.sessions`, `public.auth_events`, and `public.app_settings`—and execute `REVOKE ALL` on those tables and the `auth_events` / `simulation_runs` sequences from Supabase's `anon` and `authenticated` roles when those roles exist. Direct Supabase Data API access is therefore denied while the backend SQLAlchemy role operates normally. The browser only receives an HttpOnly session cookie and a readable CSRF token; no Supabase key is exposed.

## Metrics derived from events (Phase 5)
- Wait time = `started_at - arrived_at`
- Call delay = `called_at - arrived_at`
- Service time = `completed_at - started_at`
- Throughput = completed entries per hour
- No-show rate = NO_SHOW / (NO_SHOW + COMPLETED)
