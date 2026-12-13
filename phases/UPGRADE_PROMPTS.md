# HQMS upgrade: copy-paste prompts for Antigravity
 
Based on commit `3193ad3` (13 Dec 2026).
 
## How to use this
 
1. Save this file in your repo as `phases/UPGRADE_PROMPTS.md`.
2. Work on a branch: `git checkout -b upgrade`.
3. Paste **one prompt at a time**, in order, each in a fresh Antigravity session.
4. After each prompt, run the app yourself, read the diff, then commit. Do not move on while anything fails.
5. **Never paste your Supabase password into Antigravity** or into any file that Git tracks.
 
## Suggested week
 
| Day | Prompts | Can it be skipped? |
|---|---|---|
| Mon | 0, 1 | No |
| Tue | 2 | No |
| Wed | 3 | No |
| Thu | 4 | No |
| Fri | 5, 6 | 6 can be shortened |
| Sat | 7 | No. Do not add features after this |
| Spare | 8 | Yes (optional) |
 
---
 
## Prompt 0: rules for the upgrade
 
```text
Read AGENTS.md, README.md, docs/ and phases/UPGRADE_PROMPTS.md. Do not change any application code yet.
 
The project finished phases 0-7. We are starting upgrade phases 8-15, which correspond to Prompts 1-8 in phases/UPGRADE_PROMPTS.md.
 
Do only this:
1. Append an "Upgrade phases" section to AGENTS.md:
   - Keep all existing architecture, privacy and style rules.
   - One upgrade phase at a time. Stop after its GATE and show me the real command output.
   - Never claim a test, screenshot or manual check you did not actually run.
   - Never delete or weaken an existing test to make it pass. If one must change, explain why and wait for my approval.
   - Never write secrets into tracked files, logs or test output.
   - Never run git commit, git push, git tag, merge or reset yourself. After a GATE passes, show me
     the exact git commands (git status, git add with named files, git commit with a message) and
     wait. I run them. Show the push command separately.
2. Add .env to .gitignore (it is currently missing). Add .env.example with placeholder values only.
3. Run `ruff check .` and `pytest -q` and record the baseline in PROGRESS.md.
 
GATE: ruff clean, 92 tests pass, `git check-ignore .env` prints .env.
```
 
---
 
## Prompt 1: fix the database and known bugs
 
```text
Upgrade phase 8: database integrity and bug fixes. Keep api -> services -> repositories -> models.
Everything must work on BOTH SQLite and PostgreSQL. Write a failing test first for each bug.
 
Confirmed problems:
A. On PostgreSQL, 30 simultaneous QueueService.register calls gave 25 IntegrityError failures,
   because QueueRepository.count_prefix_today computes "count + 1". Replace it with a
   ticket_counters table (prefix, day, last_value; primary key prefix+day) incremented atomically
   with INSERT ... ON CONFLICT DO UPDATE ... RETURNING, in the same transaction as the entry.
B. SQLite foreign keys are off in the running app. Add PRAGMA foreign_keys=ON in app/database.py.
C. "One active patient per doctor" is not enforced by the database. Add a partial unique index on
   queue_entries(doctor_id) WHERE status IN ('CALLED','IN_SERVICE') (set both sqlite_where and
   postgresql_where). If a concurrent claim violates it, roll back and raise DoctorBusy.
D. API timestamps have no timezone marker, so browsers read UTC as local time (5.5 h wrong in India).
   Keep storing naive UTC, but serialize every API timestamp with a trailing Z, including
   /api/stats/hourly and /api/events.
E. POST /api/dev/synthetic returns 409 DOCTOR_BUSY if any doctor already has a patient.
   The generator must work with existing active and waiting entries without touching or breaking them,
   and must not create timestamps in the future.
F. app/api/stream.py runs blocking database work inside the async loop, once per second per client.
   Run it with asyncio.to_thread and share one snapshot between all connected clients.
 
Also add:
- CHECK triage_level BETWEEN 1 AND 3 on patients and queue_entries.
- Indexes on queue_events(entry_id), queue_events(occurred_at), queue_entries(arrived_at),
  queue_entries(patient_id).
- Alembic with one baseline migration that matches the models (Alembic may be used for PostgreSQL;
  create_all stays for SQLite, tests and simulations).
- Update requirements.txt, requirements.lock.txt and docs/DATA_MODEL.md.
 
GATE: ruff clean; all tests pass; new tests cover A-E; `alembic check` reports no differences.
An existing local hqms.db will not get the new constraints: tell me to delete it, do not delete it yourself.
```
 
---
 
## Prompt 2: move to Supabase
 
### First, do this yourself
 
1. At supabase.com, create a project named `hqms`. Choose a region near India and save the database password.
2. Create a second project named `hqms-test`, so tests never touch demo data. (As far as I know the free plan allows two; the dashboard will tell you.)
3. In each project press **Connect** and copy the **Session pooler** string (port **5432**). It works on IPv4 networks, which the direct connection does not on the free plan.
4. Create `.env` in the repo root:
 
```text
HQMS_DB_URL=postgresql+psycopg://postgres.PROJECT_REF:PASSWORD@POOLER_HOST:5432/postgres?sslmode=require
HQMS_TEST_DB_URL=postgresql+psycopg://postgres.TEST_REF:TEST_PASSWORD@TEST_POOLER_HOST:5432/postgres?sslmode=require
HQMS_DEV=1
```
 
The string must start with `postgresql+psycopg://`. Percent-encode special characters in the password (`@` becomes `%40`, `#` becomes `%23`).
 
### Then paste this
 
```text
Upgrade phase 9: PostgreSQL on Supabase. I have already created .env. Do not open, print or commit it.
 
1. Add psycopg[binary] and python-dotenv. Load .env in app/config.py. With HQMS_DB_URL unset the app
   must still run on local SQLite (this is my offline fallback).
2. Configure the engine for a remote database: pool_pre_ping=True and a small pool.
3. FastAPI only connects to Supabase. The browser must never use a Supabase key or the Data API.
4. Add an Alembic migration (PostgreSQL only) that:
   - enables Row Level Security on every table in public, including alembic_version, with no policies;
   - revokes all privileges on those tables and their sequences from anon and authenticated
     (skip safely if those roles do not exist);
   - adds triggers that reject UPDATE, DELETE and TRUNCATE on queue_events.
5. Add pytest tests marked "postgres" that use HQMS_TEST_DB_URL only, are skipped when it is unset,
   and refuse to run if it equals HQMS_DB_URL. Cover: 30 parallel registrations, parallel call-next
   for the same doctor, the event triggers. Normal tests must never read HQMS_DB_URL from .env.
6. The database is now remote: remove per-doctor repeated queries in doctors_with_active_entries,
   and compute analytics for a date range (default today) without loading every row.
7. Document setup and `alembic upgrade head` in README.md.
 
GATE: ruff clean; SQLite tests pass; postgres tests pass against the test project;
`alembic upgrade head` succeeds on the demo project. Show me the output with no connection strings.
```
 
After the gate, open the Supabase Table Editor and check that the tables exist and show RLS as enabled.
 
---
 
## Prompt 3: simulation engine
 
```text
Upgrade phase 10: simulation engine (backend only).
 
Simulations must never write fake patients into the real database. Each simulation session gets its
own in-memory SQLite database and a virtual clock, and drives the REAL QueueService and domain rules.
Test and demo data still come from app/synthetic.py. Endpoints exist only when HQMS_DEV=1.
 
Scenarios (seeded, so the same seed and actions give the same result):
1. opd_day: steady arrivals, 3 doctors.
2. surge: normal flow, then many Emergency arrivals within a few simulated minutes.
3. staffing: doctors go off duty and come back; a doctor finishes the current patient before leaving.
4. no_show_aging: high no-show rate and long waits, showing auto NO_SHOW and priority promotion.
5. full_day: all of the above in sequence.
 
API under /api/sim:
- POST /sessions {scenario, seed}
- GET /sessions/{id}: doctors, waiting list in priority order, active entries, virtual time, metrics
- POST /sessions/{id}/step {minutes}: advance the clock and apply scheduled events
- POST /sessions/{id}/actions: add_patient, add_doctor, remove_doctor, call_next, start, complete,
  no_show
- POST /sessions/{id}/reset
- POST /sessions/{id}/save: store only scenario, seed, final metrics and time in a new
  simulation_runs table in the main database
- GET /runs: saved runs, for comparing scenarios
 
Autoplay mode applies scheduled arrivals and doctor work on each step. Manual mode applies only the
user's actions. Mixed mode: autoplay is running and the user can still inject actions at any time.
Limit the number of live sessions and expire idle ones. Protect each session with a lock.
Update docs/API_SPEC.md and DATA_MODEL.md, including the Alembic migration with RLS for the new table.
 
GATE: ruff clean; all tests pass; tests prove determinism, that the real queue is unchanged after a
simulation, and one test per scenario.
```
 
---
 
## Prompt 4: design system and 3D command centre
 
```text
Upgrade phase 11: new home page with a 3D hospital. Plain HTML + ES modules, NO build step, NO npm
toolchain in the project.
 
Vendor these exact files into app/static/vendor/ so the demo works offline, and load them with an
import map: three@0.187.0 (build/three.module.js, build/three.core.js,
examples/jsm/controls/OrbitControls.js plus anything they import), gsap@3.15.1 (dist/gsap.min.js),
chart.js@4.4.7 (dist/chart.umd.js).
 
Visual direction: a dark "hospital mission control". Deep navy background, one cyan accent,
triage colours used only for triage (red Emergency, amber Urgent, green Routine), soft glass panels,
large readable numbers. Put colours, spacing and type as CSS variables in css/app.css. No emoji icons.
 
Create app/static/index.html, served at "/", with:
- A full-screen 3D isometric clinic built from simple geometry (no downloaded models): entrance,
  reception kiosk, waiting area, doctor rooms, exit.
- Patients as small figures coloured by triage that walk: entrance -> kiosk -> seat -> doctor room
  -> exit. No-shows fade out. Emergencies pulse.
- Seats reflect the real priority order returned by the API.
- A smooth camera intro, orbit/zoom, and preset views (Overview, Waiting room, Doctors).
- Live counters (waiting, being served, average wait) and navigation to Kiosk, Console, Display,
  Dashboard.
- A Live / Simulation switch. Live mode reads the existing /api/queue, /api/doctors and /api/stream.
  Never show names: ticket codes only.
 
Code: separate modules (scene, patients, animation, api, ui). The 3D layer only draws what the API
returns; no queue rules in JavaScript. Use textContent, never innerHTML.
Quality: instancing or object pooling for up to 200 patients; cap device pixel ratio at 2; pause when
the tab is hidden; honour prefers-reduced-motion; show a 2D list if WebGL is unavailable; usable at
phone width.
 
GATE: ruff clean; all tests pass (add tests for "/" and the vendored files); screenshot the page with
several waiting patients and show me; no browser console errors.
```
 
---
 
## Prompt 5: simulation controls
 
```text
Upgrade phase 12: simulation control panel on the home page, using /api/sim.
 
- One card per scenario with a "Run" button: a single click creates the session, starts autoplay and
  moves the camera to the relevant area.
- Play, Pause, Step (+5 min), Reset, speed 1x / 5x / 20x, seed input.
- Manual buttons usable at any time: Add Emergency / Urgent / Routine, Add doctor, Remove doctor,
  Call next, Start, Complete, No-show. Disable buttons that are not valid right now.
- "Guided demo" button: one click plays full_day with short on-screen captions explaining the rule
  being demonstrated (priority order, FIFO, aging, no-show expiry, atomic calling).
- Timeline of events, live wait-time chart, and "Save run" plus a comparison table of saved runs.
- Clearly label the screen SIMULATION so it is never mistaken for live data.
- Never send a new step while the previous one is in flight. Animations must stay correct at 20x.
 
GATE: all tests pass; in a real browser run each of the 5 scenarios, pause, step, inject an emergency
during autoplay, and reset. Report anything that did not work.
```
 
---
 
## Prompt 6: redesign the four existing pages
 
```text
Upgrade phase 13: restyle kiosk.html, console.html, display.html and dashboard.html with the new
design system. Add a shared navigation bar (not on display.html).
 
- Kiosk: large touch cards; animated ticket reveal showing ticket code and number of people ahead.
- Console: current patient hero card, waiting list preview, timer for the current consultation.
- Display: TV layout readable from across a room; animated "now serving" change and optional chime
  after the viewer clicks to enable sound.
- Dashboard: animated KPI cards, charts themed to match, date range filter, loading and empty states.
 
Keep the existing element ids and behaviour that tests/integration/test_static.py checks, including
the actionInFlight guard. Load Chart.js from vendor/, not from the CDN. Use textContent only.
 
GATE: all tests pass; screenshots of all four pages at desktop and 390px width.
```
 
---
 
## Prompt 7: verification (do not skip)
 
```text
Upgrade phase 14: verification only. No new features.
 
1. Run ruff check ., pytest --cov=app, and the postgres tests. Show real output.
2. Fresh clone, follow only the README, once with SQLite and once with Supabase.
3. In a browser: register, call, start, complete; confirm the display, console and 3D scene update;
   check times are correct in IST.
4. Run all 5 simulations and the guided demo.
5. Disconnect the internet and confirm the SQLite mode still runs, including the 3D page.
6. Search the Git history and tracked files for the Supabase host or password.
7. Update README, docs/ARCHITECTURE.md, docs/DEMO.md and screenshots to match what was built.
   List every known limitation honestly, including no authentication.
 
GATE: a table of each check with PASS / FAIL / NOT RUN and evidence.
```
 
---
 
## Prompt 8 (optional): departments
 
Only if everything above passes with time to spare.
 
```text
Upgrade phase 15: add departments (General, Emergency, Paediatrics).
New departments table; nullable department_id on doctors and queue entries. A doctor with a department
calls only from it; a doctor without one serves all, so existing API calls and tests keep working.
department_id is optional at registration. Add the migration with RLS, kiosk selection, separate
waiting zones in the 3D scene, and tests. Update the docs.
 
GATE: ruff clean; all SQLite and postgres tests pass; old requests without department_id still work.
```
 
---
 
## Before your demo
 
- Supabase pauses free projects after 7 days of low activity. Open the dashboard the day before and resume it if needed.
- Rehearse once on the offline SQLite mode, in case college Wi-Fi fails. Comment out `HQMS_DB_URL` in `.env` to switch.
- Run a single server process. Simulation sessions live in memory.
- The app has no login. Do not expose it on the public internet with `HQMS_DEV=1`.
- Be ready to explain the atomic claim, the ticket counter and why simulations use a separate database.
 