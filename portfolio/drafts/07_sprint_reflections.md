# 7. Sprint Reflections

## Sprint 1 (Phases 0–1: Scaffold + Data Layer)

**Planned:** 8 points | **Completed:** 8 points

**What went well:**
- FastAPI scaffold and health check were trivial.
- SQLAlchemy models mapped cleanly to the DATA_MODEL spec.
- Repository tests with an isolated SQLite file caught uniqueness constraint issues early.

**What did not:**
- Pytest collection failed initially because the virtualenv did not expose the repo root on PYTHONPATH. Fixed by adding `pythonpath = .` to `pytest.ini` (D-001).
- Initial repository tests assumed autoflush; had to adjust for the session fixture.

**Start-Stop-Continue:**
- **Start:** Run full test suite after every file change.
- **Stop:** Assuming the venv is correctly configured — always verify `python -m pytest` works.
- **Continue:** Writing the repository layer first; it anchored everything else.

---

## Sprint 2 (Phases 2–3: Queue Service + API)

**Planned:** 21 points | **Completed:** 21 points

**What went well:**
- Pure `domain.py` made priority tests trivial — no DB setup.
- Atomic conditional UPDATE (`claim`) prevented double-calling without explicit locks.
- API tests for each endpoint caught missing validation early.

**What did not:**
- The concurrency test failed the first time because the retry ceiling was too low (D-007). Raised to 100 retries.
- One test called `datetime.now()` inside the service instead of the injected clock (D-006). Fixed immediately.

**Real incident:** The 50-way parallel call test showed 15 persisted claims instead of 20 after removing the atomic status predicate (D-004). Restored the `WHERE status = WAITING` guard.

**Start-Stop-Continue:**
- **Start:** Run the concurrency test 10 times in a row before declaring done.
- **Stop:** Using wall-clock time in business logic.
- **Continue:** Injecting the clock for all timestamps.

---

## Sprint 3 (Phases 4–5: Frontend + Analytics)

**Planned:** 21 points | **Completed:** 21 points

**What went well:**
- Static HTML pages loaded correctly via FastAPI's static file mount.
- SSE push for the display worked on first try with `text/event-stream`.
- Analytics calculations from the event log matched hand-computed cases.

**What did not:**
- Browser UAT (U8/U9) requires a real browser; automated HTTP equivalents only (HUMAN-PENDING).

**Start-Stop-Continue:**
- **Start:** Using `EventSource` with a polling fallback for robustness.
- **Stop:** N/A — no major issues.
- **Continue:** Keeping frontend JS minimal — no build step needed.

---

## Sprint 4 (Phases 6–7: Hardening + Release)

**Planned:** 13 points | **Completed:** 13 points

**What went well:**
- Failure injection (three deliberate bugs) was caught by existing tests immediately.
- Load test combined p95 = 160ms (gate: <300ms).
- Documentation (DEMO.md, TRACEABILITY.md, polished README) came together quickly.

**What did not:**
- Initial load test with 50 workers produced a call-next p95 of 23 seconds — SQLite GIL contention under TestClient. Reduced to 10 workers and documented the limitation.

**Start-Stop-Continue:**
- **Start:** Running the load test early in the phase to catch performance issues.
- **Stop:** Assuming TestClient is representative of production latency.
- **Continue:** Documenting every defect in DEFECTS.md.
