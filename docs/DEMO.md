# HQMS Demo Script (5 minutes)

A rehearsed walkthrough for a live demo or recorded video.
Four browser windows: kiosk, console, display, dashboard.

## Setup (before the demo starts)

```bash
# Start from repo root
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
HQMS_DEV=1 uvicorn app.main:app --reload
```

Open four tabs:
| Tab | URL |
|---|---|
| 1 — Kiosk | http://127.0.0.1:8000/kiosk.html |
| 2 — Console | http://127.0.0.1:8000/console.html |
| 3 — Display | http://127.0.0.1:8000/display.html |
| 4 — Dashboard | http://127.0.0.1:8000/dashboard.html |

---

## Step 1 — Register one patient of each triage level (60 s)

1. **Kiosk tab:** click **Emergency** → ticket `E-001` appears.
2. Click **Urgent** → ticket `U-001` appears.
3. Click **Routine** → ticket `R-001` appears.
4. **Display tab:** confirm all three codes appear in the "Up next" list in
   Emergency → Urgent → Routine order. (Priority rule FR-03.)

---

## Step 2 — Call next with Doctor 1; display updates live (60 s)

1. **Console tab:** select **Doctor 1**, click **Call next**.
2. Display shows `E-001` under "Now serving: Doctor 1" within ~1 second (SSE push).
3. Click **Start** on E-001; then **Complete** it.
4. Display clears E-001; U-001 is now at the top of the next list.
5. Point out: every step writes an immutable event (FR-10).

---

## Step 3 — Show an invalid action producing a clear error (30 s)

1. **Console tab:** try to click **Call next** for Doctor 1 again while Doctor 1
   already has U-001 (or manually mark U-001 as CALLED then try to start
   consultation from WAITING state).
2. Alternatively, attempt to complete a WAITING ticket via the API console
   (`POST /api/queue/{id}/complete` on a WAITING entry).
3. The API returns `409 INVALID_TRANSITION`; the console shows a friendly red
   error banner. (FR-09, NFR-06.)

---

## Step 4 — Generate 300 synthetic patients and show the dashboard (90 s)

1. **Dashboard tab:** click **Generate demo data** (visible when `HQMS_DEV=1`).
2. The page refreshes; mean/p90 wait-time bars show Emergency shortest,
   Routine longest (priority works as designed).
3. Hourly arrivals/completions chart fills in.
4. Throughput and no-show KPI cards populate.
5. Point out: all data comes from `app/synthetic.py` — no real patient data ever
   stored (NFR-03, FR-15).

---

## Step 5 — Show the test report and coverage (30 s)

Switch to a terminal and run:

```bash
pytest --cov=app --cov-report=term-missing -q
```

Expected output:
```
92 passed, 1 warning in 2.97s
TOTAL  627  24  96%
```

Highlight:
- `domain.py` 100% — the pure priority and state-machine rules are exhaustively tested.
- `repositories.py` 100% — every SQL query path is covered.
- Concurrency test: 50 parallel `call_next` calls, 10 consecutive green runs (NFR-02).

---

## Talking points

- **Layered architecture** — routers never touch the ORM; domain is pure Python.
- **Injected clock** — deterministic tests for all wait-time calculations.
- **Atomic conditional UPDATE** — prevents double-calling without application locks.
- **Append-only event log** — the audit trail enables analytics and failure replay.
- **SQLite → PostgreSQL** — one environment variable swap; zero code change.
- **Known limitation** — no authentication (scope control, not an oversight).
