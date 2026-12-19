# API Specification

Base path `/api`. JSON in and out. Swagger at `/docs`.

Authentication is a server-side opaque session cookie (`hqms_session`,
HttpOnly) issued by `POST /api/auth/login`. Mutating requests must also send the
readable `hqms_csrf` cookie value in the `X-CSRF-Token` header. The browser never
receives a Supabase key.

## Access levels

| Level | Meaning |
|---|---|
| Public | No session required (health, snapshot, stream, kiosk registration) |
| Any staff | `ADMIN`, `RECEPTIONIST`, `DOCTOR`, or `VIEWER` |
| Admin | `ADMIN` only |
| Admin/Viewer | `ADMIN` or `VIEWER` |
| Reception | `ADMIN` or `RECEPTIONIST` |
| Doctor/Admin | `ADMIN` or the linked `DOCTOR` account |

## System and queue endpoints

| Method | Path | Access | Purpose | Success | Errors |
|---|---|---|---|---|---|
| GET | `/api/health` | Public | Liveness | 200 `{"status":"ok"}` | |
| POST | `/api/patients` | Reception session or `X-Kiosk-Key` | Register patient and create queue entry (FR-01) | 201 entry | 401, 403, 422 |
| GET | `/api/queue` | Any staff | Waiting list in priority order | 200 list | 401 |
| GET | `/api/queue/snapshot` | Public | Now serving + next 10 waiting (FR-11) | 200 | |
| GET | `/api/queue/entries` | Admin, Reception, Viewer | Paginated history (`status`, `triage_level`, `doctor_id`, `search`, `is_simulation`, `start_date`, `end_date`, `limit`, `offset`) | 200 page envelope | 401, 403, 422 |
| GET | `/api/queue/entries/{entry_id}` | Admin, Reception, Viewer | Entry plus append-only event timeline | 200 detail | 401, 403, 404 |
| POST | `/api/queue/call-next` | Doctor/Admin | Body `{doctor_id}`; call next patient (FR-04) | 200 entry | 401, 403, 404 `QUEUE_EMPTY`, 409 `DOCTOR_BUSY` |
| POST | `/api/queue/{entry_id}/start` | Doctor/Admin | CALLED to IN_SERVICE | 200 | 401, 403, 404, 409 |
| POST | `/api/queue/{entry_id}/complete` | Doctor/Admin | IN_SERVICE to COMPLETED | 200 | 401, 403, 404, 409 |
| POST | `/api/queue/{entry_id}/no-show` | Doctor/Admin | CALLED to NO_SHOW | 200 | 401, 403, 404, 409 |
| POST | `/api/queue/{entry_id}/cancel` | Reception | WAITING to CANCELLED | 200 | 401, 403, 404, 409 |
| PATCH | `/api/queue/{entry_id}/priority` | Admin | WAITING only: override triage level and append `PRIORITY_CHANGED` | 200 entry | 401, 403, 404, 409, 422 |
| GET | `/api/doctors` | Any staff | List doctors and current entry | 200 | 401 |
| POST | `/api/doctors` | Admin | Create a doctor/room (audited) | 201 doctor | 400, 401, 403, 422 |
| PATCH | `/api/doctors/{doctor_id}` | Admin | Rename or toggle duty; blocks off-duty with an active patient | 200 doctor | 400, 401, 403, 404, 409 |
| GET | `/api/stats/summary` | Admin/Viewer | Wait, service, throughput, no-show metrics (FR-12) | 200 | 401, 403 |
| GET | `/api/stats/hourly` | Admin/Viewer | Arrivals and completions grouped by hour | 200 | 401, 403 |
| GET | `/api/events` | Admin/Viewer | Recent event log (`event_type`, `entry_id`, `simulation_only`, `from`, `to`, `limit` max 1000, `offset`); returns `X-Total-Count` | 200 list | 401, 403, 422 |
| GET | `/api/stats/export.csv` | Admin/Viewer | Privacy-safe queue-history CSV for `start_date`/`end_date`; includes a `simulation` true/false column | 200 `text/csv` | 401, 403, 422 |
| GET | `/api/audit/queue-events` | Admin/Viewer | Paginated append-only queue audit (`event_type`, `entry_id`, `simulation_only`, dates, `limit`, `offset`) | 200 page envelope | 401, 403, 422 |
| GET | `/api/stream` | Public | Server-Sent Events of privacy-safe ticket/doctor snapshot | 200 `text/event-stream` | |
| POST | `/api/dev/synthetic` | Admin, `HQMS_DEV=1` | Generate traffic `{count, seed}` (FR-15) | 201 | 401, 403, 404, 422 |

`GET /api/queue` is ordered by effective triage priority with FIFO inside a
level: lower triage numbers rank ahead, aging promotes waiting tickets one level
per `aging_minutes` interval (capped at Emergency; `0` disables aging), and at
the same effective level a genuinely triaged Emergency ranks ahead of an aged-up
ticket before arrival time and entry id break ties. Priority overrides are
restricted to waiting tickets, append a `PRIORITY_CHANGED` queue event with the
previous and new levels, and never rewrite earlier events. `/api/queue/snapshot`
returns `now_serving` (active CALLED / IN_SERVICE entries) and `next` (up to ten
waiting entries in the same order). Doctors may only call and transition entries
linked to their own `doctor_id`; the server ignores an attempt to target another
room. Cancelling is limited to waiting entries by service rules.

### Emergency auto-routing (`auto_route`)

`POST /api/patients` accepts an optional boolean `auto_route` (default `false`).
When `auto_route` is `true` and the triage level is `EMERGENCY`, registration
also routes the emergency to a room in the same transaction. The public
registration response is the anonymous `EntryOut` schema without the
simulation-only `source` and `is_simulation` fields:

1. It inherits the room of the most recent preceding entry when that room is
   linked to an active doctor; an occupant in that room is returned to `WAITING`
   with a `PREEMPTED` event (`detail` records `preempted by <ticket>`) and the
   emergency is marked `CALLED` with an event detail of `inherited from <ticket>`.
2. Otherwise it claims the first free active doctor (falling back cleanly if the
   predecessor is unassigned, inactive, or the claim fails).
3. If every active doctor is occupied, it preempts the least urgent/latest
   `CALLED` entry and takes that room. Entries already `IN_SERVICE` are not
   selected by this fallback; the emergency stays `WAITING` in priority order
   when no room can be claimed.

Calling `complete` or `no_show` on an on-duty doctor's active entry, or applying
a priority override to `EMERGENCY`, also auto-routes the oldest waiting genuine
emergency into a newly freed on-duty room. `call_next` selects waiting genuine
emergencies first through normal priority ordering. Kiosk and staff SPA
registrations send `auto_route: true` for emergency registration; other triage
levels ignore the flag.

## Authentication and staff administration

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/api/auth/login` | Public | Shared username/password sign-in for staff and patient roles; sets cookies |
| POST | `/api/auth/register` | Public | Create a PII-free `PATIENT` account from the welcome page and sign it in |
| GET | `/api/auth/oauth/start` | Public | Redirect to Supabase/Google (server-mediated PKCE) |
| GET | `/api/auth/oauth/callback` | Public | Verify OAuth state, exchange the code, set cookies |
| POST | `/api/auth/logout` | Any signed-in user | Revoke the current session and clear both cookies |
| GET | `/api/auth/me` | Any signed-in user | Current user, role, permissions, linked doctor |
| POST | `/api/auth/change-password` | Any signed-in user, local mode | Rotate the password and revoke other sessions |
| GET | `/api/auth/sessions` | Any signed-in user | List your own live sessions |
| DELETE | `/api/auth/sessions/{session_id}` | Any signed-in user | Revoke one of your own sessions |
| GET | `/api/auth/events` | Admin/Viewer | Paginated append-only sign-in and account audit |
| GET | `/api/auth/demo-accounts` | Public | Demo sign-in shortcuts; empty unless `HQMS_DEV=1` |
| GET | `/api/users` | Admin | Paginated staff list (`role`, `is_active`, `search`, `limit`, `offset`) |
| POST | `/api/users` | Admin | Create a staff account; returns a one-time temp password in local mode |
| PATCH | `/api/users/{user_id}` | Admin | Change role, email, doctor link, or active flag |
| POST | `/api/users/{user_id}/reset-password` | Admin | Issue a one-time local password and revoke sessions |
| DELETE | `/api/users/{user_id}/sessions` | Admin | Force sign-out by revoking every live session |
| GET | `/api/settings/public` | Public | Display-safe `clinic_name`, `display_message`, `display_chime` |
| GET | `/api/settings` | Admin | Effective clinic and queue-rule settings |
| PUT | `/api/settings` | Admin | Validate and persist settings (audited) |

The final active administrator cannot be demoted or disabled. Disabling a staff
account revokes its sessions immediately. `DOCTOR` accounts must link to an
existing doctor/room, and doctor IDs in responses are never chosen from client
input for scoped transitions.

## Schemas

```jsonc
// POST /api/patients request
{ "triage_level": 1 }                      // 1 EMERGENCY, 2 URGENT, 3 ROUTINE
{ "triage_level": 2, "gender": "FEMALE" } // optional synthetic avatar label: FEMALE|MALE|OTHER (default OTHER)
{ "triage_level": 1, "auto_route": true } // optional emergency room auto-routing (default false)

// QueueEntry response
{
  "id": 12, "ticket_code": "U-004", "triage_level": 2, "status": "WAITING",
  "doctor_id": null, "patient_gender": "FEMALE",
  "is_simulation": false, "source": null,  // omitted on POST /api/patients responses
  "arrived_at": "2026-01-12T09:15:03",
  "called_at": null, "started_at": null, "completed_at": null
}
// is_simulation marks automated-simulation arrivals; source carries the
// arrival event tag (e.g. "sim:auto-lz4k2") and is null for real patients.

// Error response (all errors)
{ "error": { "code": "INVALID_TRANSITION", "message": "Cannot go from WAITING to COMPLETED" } }

// POST /api/auth/login request (exactly one identifier)
{ "username": "admin", "password": "..." }
{ "email": "admin@hqms.local", "password": "..." }

// POST /api/auth/register request
{ "username": "patient.one", "password": "..." }

// AuthUserOut (login, register, and /api/auth/me)
{
  "id": "9f1b...", "username": "admin", "email": "admin@hqms.local",
  "role": "ADMIN", "doctor_id": null, "is_active": true,
  "permissions": ["queue:read", "queue:register", "..."]
}

// DemoAccountsOut (GET /api/auth/demo-accounts; enabled=false in production)
{
  "enabled": true, "password": "hqms-demo-1234",
  "accounts": [
    {"username": "admin", "role": "ADMIN", "label": "Administrator",
     "description": "Queue, staff, users, analytics, settings"}
  ]
}

// UserPageOut
{
  "items": [{"id": "9f1b...", "username": "admin", "email": "admin@hqms.local",
             "role": "ADMIN", "doctor_id": null, "is_active": true,
             "created_at": "2026-12-15T09:00:00Z", "last_login_at": null,
             "active_sessions": 1}],
  "total": 1, "limit": 50, "offset": 0
}

// GET /api/stats/summary
{
  "total_entries": 240,
  "by_triage": {
    "EMERGENCY": {"count": 20, "wait_mean_min": 2.1, "wait_median_min": 1.8, "wait_p90_min": 4.0},
    "URGENT":    {"count": 80, "wait_mean_min": 14.2, "wait_median_min": 12.0, "wait_p90_min": 28.5},
    "ROUTINE":   {"count": 140, "wait_mean_min": 33.9, "wait_median_min": 30.1, "wait_p90_min": 61.0}
  },
  "service_mean_min": 11.4,
  "throughput_per_hour": 18.5,
  "no_show_rate": 0.06
}
```

Error codes: `NOT_FOUND`, `INVALID_TRANSITION`, `DOCTOR_BUSY`, `QUEUE_EMPTY`,
`SESSION_LIMIT_REACHED`, `UNAUTHENTICATED`, `INVALID_CREDENTIALS`, `FORBIDDEN`,
`RATE_LIMITED`, `CONFLICT`, `VALIDATION_ERROR`.

Request validation errors return HTTP 422 using the same envelope:
`{ "error": { "code": "VALIDATION_ERROR", "message": "Request validation failed", "details": [...] } }`.
Unauthenticated callers receive 401 `UNAUTHENTICATED`; insufficient roles receive
403 `FORBIDDEN`; missing or mismatched CSRF tokens receive 403 `FORBIDDEN`.
`GET /api/queue` ordering and the `/api/queue/snapshot` contents are assembled
by `QueueService`; routers do not execute ORM queries.

## Kiosk protection

`POST /api/patients` accepts a staff `RECEPTIONIST`/`ADMIN` session or the
`X-Kiosk-Key` header. When `HQMS_KIOSK_KEY` is unset the endpoint stays open for
LAN demos; when set, unkeyed or mismatched calls return 401.

---

## Simulation Engine (`/api/sim/*`, Dev-Only)

All endpoints under `/api/sim` are an internal development and scenario-testing tool. They execute each session against an isolated, per-session in-memory SQLite database and virtual clock (driving the real `QueueService` and domain rules without ever writing patients, doctors, entries, or events into the main database).

### Dev-Only Gating & Resource Limits

- **Dev gating (`HQMS_DEV=1`)**: Every `/api/sim/*` endpoint checks `settings.dev_enabled` (`HQMS_DEV=1`) on each request via `require_dev`. When `HQMS_DEV != 1`, all `/api/sim/*` endpoints return HTTP `404` (`{"detail": "Development endpoints are disabled"}`).
- **Live session limit (`HQMS_SIM_MAX_SESSIONS`)**: Configurable positive integer (`>= 1`, default `20`). Creating a session when `max_sessions` live sessions remain after purging expired sessions returns HTTP `429`:
  ```json
  { "error": { "code": "SESSION_LIMIT_REACHED", "message": "Maximum live simulation sessions reached" } }
  ```
- **Idle expiration (`HQMS_SIM_IDLE_TTL_SECONDS`)**: Configurable finite positive float (`> 0`, default `900`, i.e., 15 minutes). Idle sessions are lazily purged and their in-memory SQLite engines disposed once `monotonic_now - last_accessed_at >= idle_ttl_seconds`.
- **Per-session locking & virtual clock**: Each live session is guarded by a per-session `threading.RLock` and starts deterministically at `2026-01-12T08:00:00Z` (`elapsed_minutes: 0`).

### Simulation Endpoints

| Method | Path | Request Body / Query | Success | Errors |
|---|---|---|---|---|
| `POST` | `/api/sim/sessions` | `SimSessionCreate`: `{"scenario", "seed"?: 42, "mode"?: "autoplay"}` (`seed`: strict signed 32-bit int `-2147483648..2147483647`) | `201` `SimSessionOut` | `404`, `422`, `429` (`SESSION_LIMIT_REACHED`) |
| `GET` | `/api/sim/sessions/{session_id}` | — | `200` `SimSessionOut` | `404` |
| `POST` | `/api/sim/sessions/{session_id}/mode` | `SimModeUpdate`: `{"mode"}` | `200` `SimSessionOut` | `404`, `422` |
| `POST` | `/api/sim/sessions/{session_id}/step` | `SimStepRequest`: `{"minutes"}` (`1..720`, strict int) | `200` `SimSessionOut` | `404`, `422` |
| `POST` | `/api/sim/sessions/{session_id}/actions` | `SimActionRequest`: `{"action", ...}` | `200` `SimActionOut` | `404`, `409`, `422` |
| `POST` | `/api/sim/sessions/{session_id}/reset` | — | `200` `SimSessionOut` | `404` |
| `POST` | `/api/sim/sessions/{session_id}/save` | — | `201` `SimulationRunOut` | `404` |
| `GET` | `/api/sim/runs` | Query `?scenario=<ScenarioName>&limit=50` (`1..200`) | `200` `list[SimulationRunOut]` | `404`, `422` |

### Seeded Scenarios (`ScenarioName`)

All five scenarios start at `elapsed_minutes = 0` with `0` waiting patients and deterministic seeded RNG (`random.Random(seed)`):

1. `opd_day`: 3 active doctors (`Doctor 1`..`3`), steady arrivals (`p = 0.25/min`, standard triage weights `0.10` Emergency / `0.35` Urgent / `0.55` Routine), `0.05` no-show probability, `8..15` min service duration.
2. `surge`: 3 active doctors; steady arrivals (`t <= 20`), then an Emergency surge window (`21 <= t <= 30`, `1..2` `EMERGENCY` arrivals per minute), then steady recovery (`t > 30`).
3. `staffing`: 3 active doctors with steady arrivals (`p = 0.30/min`, `10..18` min service); `Doctor 2` goes off duty at `t=20` and returns at `t=55`, and `Doctor 3` goes off duty at `t=35` and returns at `t=70`. Off-duty doctors finish their current patient before becoming idle and never call new patients while inactive.
4. `no_show_aging`: 2 active doctors, brisk Routine-heavy arrivals (`p = 0.45/min` for `t <= 80`, then `0.30/min`; weights `0.05` E / `0.25` U / `0.70` R) and `0.40` no-show probability on call, driving auto `NO_SHOW` after `grace_minutes` (`10`) and priority aging after `aging_minutes` (`60`).
5. `full_day`: all phases in sequence over `240+` simulated minutes (steady OPD `1..40` -> Emergency surge `41..50` -> recovery `51..80` -> staffing breaks `81..130` -> high no-show & aging `131..220` -> wind-down `t > 220`).

### Simulation Modes (`SimulationMode`) & Action Injection

- `autoplay` (default on `POST /api/sim/sessions`): each `step` tick advances virtual time 1 minute, runs `expire_called()`, applies scheduled staffing changes and arrivals, advances in-flight doctor transitions (`start` / `complete`), and assigns idle active doctors via `call_next`.
- `manual`: each `step` tick only advances the virtual clock 1 minute and runs `expire_called()`; no scheduled arrivals, staffing changes, or automated transitions are applied.
- `mixed`: runs `autoplay` ticks on `step` while allowing manual action injection at any time.
- **Action injection**: `POST /api/sim/sessions/{session_id}/actions` is accepted in **all three modes** (`autoplay`, `manual`, `mixed`) and never modifies the session's `mode` (switch modes explicitly via `POST /api/sim/sessions/{session_id}/mode`). Stepping `N` minutes produces the same state as stepping sequentially in smaller chunks summing to `N`.

### Manual / Mixed Actions (`SimActionType`)

All request bodies use `extra="forbid"` and strict integer validation (booleans and numeric strings are rejected with HTTP `422` `VALIDATION_ERROR`). Per-action field rules:

| `action` | Required Fields | Optional Fields | Forbidden Fields | Effect |
|---|---|---|---|---|
| `add_patient` | `triage_level` (`1`, `2`, `3`) | — | `doctor_id`, `entry_id`, `name` | Register anonymous patient via `QueueService.register` |
| `add_doctor` | — | `name` (1–50 chars after strip; defaults to `Doctor N`) | `triage_level`, `doctor_id`, `entry_id` | Create active doctor via `QueueService.add_doctor` |
| `remove_doctor` | `doctor_id` (`> 0`) | — | `triage_level`, `entry_id`, `name` | Mark doctor off-duty (`is_active = false`, idempotent); active patient finishes normally |
| `call_next` | `doctor_id` (`> 0`) | — | `triage_level`, `entry_id`, `name` | Call next priority waiter via `QueueService.call_next` |
| `start` | `entry_id` (`> 0`) | — | `triage_level`, `doctor_id`, `name` | Transition `CALLED -> IN_SERVICE` via `QueueService.start` |
| `complete` | `entry_id` (`> 0`) | — | `triage_level`, `doctor_id`, `name` | Transition `IN_SERVICE -> COMPLETED` via `QueueService.complete` |
| `no_show` | `entry_id` (`> 0`) | — | `triage_level`, `doctor_id`, `name` | Transition `CALLED -> NO_SHOW` via `QueueService.no_show` |

### Simulation Request & Response Schemas

```jsonc
// POST /api/sim/sessions request (SimSessionCreate)
{ "scenario": "opd_day", "seed": 42, "mode": "autoplay" } // seed: strict signed 32-bit int (-2147483648..2147483647, default 42) matching simulation_runs.seed

// POST /api/sim/sessions/{session_id}/mode request (SimModeUpdate)
{ "mode": "mixed" }

// POST /api/sim/sessions/{session_id}/step request (SimStepRequest)
{ "minutes": 30 }                          // strict int, 1 <= minutes <= 720

// POST /api/sim/sessions/{session_id}/actions request (SimActionRequest)
{ "action": "add_patient", "triage_level": 1 }

// MetricsSummaryOut (embedded in SimSessionOut.metrics and SimulationRunOut.metrics; matches GET /api/stats/summary)
{
  "total_entries": 18,
  "by_triage": {
    "EMERGENCY": { "count": 2, "wait_mean_min": 1.0, "wait_median_min": 1.0, "wait_p90_min": 1.0 },
    "URGENT":    { "count": 6, "wait_mean_min": 4.5, "wait_median_min": 4.0, "wait_p90_min": 7.5 },
    "ROUTINE":   { "count": 10, "wait_mean_min": 9.2, "wait_median_min": 8.0, "wait_p90_min": 14.0 }
  },
  "service_mean_min": 11.2,
  "throughput_per_hour": 14.0,
  "no_show_rate": 0.067
}

// SimSessionOut (201 on create, 200 on get/mode/step/reset)
{
  "session_id": "5b7d2c6a-8f4e-4d91-9b1f-9a8d7e6c5b4a",
  "scenario": "opd_day",
  "seed": 42,
  "mode": "autoplay",
  "virtual_time": "2026-01-12T08:30:00Z",
  "elapsed_minutes": 30,
  "doctors": [ /* list[DoctorOut] */ ],
  "waiting": [ /* list[EntryOut] in effective-priority FIFO order */ ],
  "active_entries": [ /* list[EntryOut] currently CALLED or IN_SERVICE */ ],
  "metrics": { /* MetricsSummaryOut computed over virtual start_date..virtual_time.date() */ },
  "events": [ /* list[EventOut], newest up to 100 */ ]
}

// SimActionOut (200 on POST /api/sim/sessions/{session_id}/actions)
{
  "action": "call_next",
  "entry": { /* EntryOut | null (present for add_patient, call_next, start, complete, no_show) */ },
  "doctor": { /* DoctorOut | null (present for add_doctor, remove_doctor, call_next) */ },
  "state": { /* SimSessionOut */ }
}

// SimulationRunOut (201 on save, items in 200 GET /api/sim/runs)
{
  "id": 1,
  "scenario": "opd_day",
  "seed": 42,
  "simulated_minutes": 60,
  "final_virtual_time": "2026-01-12T09:00:00Z",
  "metrics": { /* MetricsSummaryOut */ },
  "created_at": "2026-12-14T18:00:00Z"
}
```
