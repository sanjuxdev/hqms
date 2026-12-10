# Phase 5: Live Updates, Synthetic Data and Analytics (the data-collection core)

**Goal:** real-time display, a data generator, and statistics computed from the event log.
**Prerequisite:** GATE 4 passed. **Sprint 3.**

## Part A: Synthetic data (`app/synthetic.py`)

```python
import random
from datetime import timedelta
from app.enums import TriageLevel
from app.services.queue_service import QueueService

TRIAGE_WEIGHTS = [(TriageLevel.EMERGENCY, 0.10), (TriageLevel.URGENT, 0.35), (TriageLevel.ROUTINE, 0.55)]

def generate(session, clock, count: int, seed: int = 42, doctors: int = 2):
    """Simulate a clinic day: arrivals spread over time, doctors call/start/complete."""
    rng = random.Random(seed)
    svc = QueueService(session, clock=clock)
    ...
```
Simulation idea: step a fake clock minute by minute; each minute, arrivals follow a Poisson-like draw (`rng.random() < rate`); each free doctor calls next, patient starts after 0-2 min, service lasts a random 5-20 min, 5% become no-shows. Same seed must give identical output (needed for tests).

`POST /api/dev/synthetic` and `scripts/seed.py` call this. Guard the endpoint with an env flag `HQMS_DEV=1`.

## Part B: Analytics (`app/services/analytics_service.py`)

```python
import pandas as pd
from sqlalchemy import select
from app.models import QueueEntry

def load_entries_df(session) -> pd.DataFrame:
    rows = session.execute(select(QueueEntry)).scalars().all()
    return pd.DataFrame([{
        "ticket": r.ticket_code, "triage": r.triage_level, "status": r.status,
        "arrived_at": r.arrived_at, "called_at": r.called_at,
        "started_at": r.started_at, "completed_at": r.completed_at,
    } for r in rows])

def summary(df: pd.DataFrame) -> dict:
    """FR-12. Wait = started_at - arrived_at, in minutes. Only entries that started."""
    names = {1: "EMERGENCY", 2: "URGENT", 3: "ROUTINE"}
    started = df.dropna(subset=["started_at"]).copy()
    started["wait_min"] = (started["started_at"] - started["arrived_at"]).dt.total_seconds() / 60
    by = {}
    for level, name in names.items():
        w = started.loc[started["triage"] == level, "wait_min"]
        by[name] = {
            "count": int((df["triage"] == level).sum()),
            "wait_mean_min": round(float(w.mean()), 2) if len(w) else None,
            "wait_median_min": round(float(w.median()), 2) if len(w) else None,
            "wait_p90_min": round(float(w.quantile(0.9)), 2) if len(w) else None,
        }
    done = df.dropna(subset=["completed_at"])
    service = (done["completed_at"] - done["started_at"]).dt.total_seconds() / 60
    finished = (df["status"].isin(["COMPLETED", "NO_SHOW"])).sum()
    return {
        "total_entries": int(len(df)),
        "by_triage": by,
        "service_mean_min": round(float(service.mean()), 2) if len(service) else None,
        "throughput_per_hour": throughput(done),
        "no_show_rate": round(float((df["status"] == "NO_SHOW").sum() / finished), 3) if finished else 0.0,
    }
```
Also implement `throughput(done_df)` (completed / hours between first arrival and last completion, guard against zero) and `hourly(df)` (arrivals and completions grouped with `dt.floor("h")`).

Endpoints: `/api/stats/summary`, `/api/stats/hourly`, `/api/events`.

**Tests use a hand-built DataFrame** with known timestamps so the expected numbers can be computed by hand and written into the test. Never test analytics only against random data.

## Part C: Live updates (`app/api/stream.py`)

```python
import asyncio, json
from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse
from app.database import SessionLocal
from app.services.queue_service import QueueService

router = APIRouter()

@router.get("/api/stream")
async def stream(request: Request):
    async def gen():
        last = None
        while True:
            if await request.is_disconnected():
                break
            with SessionLocal() as s:
                payload = json.dumps(QueueService(s).snapshot(), default=str)
            if payload != last:
                yield f"data: {payload}\n\n"
                last = payload
            await asyncio.sleep(1)
    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache"})
```
Implement `QueueService.snapshot()` returning `{"now_serving": [{"doctor": name, "ticket": code}], "next": [codes...]}`.

Update `display.html` to use `new EventSource("/api/stream")`, falling back to polling if it errors.

## Part D: `dashboard.html`
Chart.js (CDN) with: bar chart of mean/p90 wait by triage; line chart of arrivals vs completions per hour; KPI cards (throughput, no-show rate). Button "Generate demo data" calls the synthetic endpoint.

## Tests

| Test | Req |
|---|---|
| `test_synthetic_same_seed_same_result` | FR-15 |
| `test_synthetic_generates_requested_count` | FR-15 |
| `test_synthetic_only_valid_states_and_ordered_timestamps` | FR-15, FR-09 |
| `test_wait_time_exact_values` (hand-built data: waits 10, 20, 30 gives mean 20, median 20) | FR-12 |
| `test_p90_known_value` | FR-12 |
| `test_emergency_wait_lower_than_routine_on_synthetic_day` (priority actually works) | FR-03, FR-12 |
| `test_no_show_rate_known_value` | FR-12 |
| `test_empty_database_summary_no_crash` | FR-12 |
| `test_throughput_zero_division_guard` | FR-12 |
| `test_snapshot_reflects_call_next` | FR-11 |
| `test_stream_endpoint_content_type` | FR-11 |
| `test_stats_endpoints_200` | FR-12 |
| `test_stats_response_time_under_300ms_with_500_entries` | NFR-01 |

## GATE 5

- [ ] Gates 0-4 tests pass
- [ ] Analytics tests use hand-computed expected values and pass
- [ ] Seeded demo (`python scripts/seed.py --count 300`) produces a dashboard with sensible charts
- [ ] Display updates live in two open browser windows
- [ ] NFR-01 timing test passes
- [ ] Coverage of `analytics_service.py` at least 85%
- [ ] `git tag phase-5-pass`

## Portfolio evidence
Dashboard screenshots and real numbers (average wait by level, throughput) for the estimation, sprint reflection and final reflection.
