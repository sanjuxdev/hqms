# Phase 6: Hardening (Reliability, Edge Cases, Quality)

**Goal:** make the system robust and produce the evidence for quality and failure analysis.
**Prerequisite:** GATE 5 passed. **Sprint 4.**

## Tasks

### 1. No-show timeout (FR-13)
`QueueService.expire_called(now)`: every CALLED entry where `now - called_at > grace_minutes` becomes NO_SHOW with an event. Run it before each `call_next` and from a background task every 30 s.

### 2. Anti-starvation aging (FR-14, optional)
Change the priority key to an *effective level*: a ROUTINE entry waiting longer than `aging_minutes` is treated as URGENT; an URGENT entry waiting longer than `2 * aging_minutes` is treated as EMERGENCY. Keep it a pure function in `domain.py`:
```python
def effective_level(triage_level, arrived_at, now, aging_minutes):
    waited = (now - arrived_at).total_seconds() / 60
    promotions = int(waited // aging_minutes)
    return max(1, triage_level - promotions)
```
`pick_next(waiting, now, aging_minutes)` sorts by `(effective_level, arrived_at, id)`. Add `aging_minutes=0` meaning disabled. Update Phase 2 tests so they still pass with aging disabled.

### 3. Defensive behaviour
- Validate all inputs (types, ranges); reject extra fields in request bodies (`model_config = ConfigDict(extra="forbid")`).
- Double-click protection in UI (disable button while a request is in flight).
- Return consistent errors for malformed JSON.
- Log every state change at INFO and every error at WARNING.
- Make the app start cleanly with an empty database.

### 4. Failure injection (feeds the failure case study)
Deliberately create these bugs in a scratch branch, write a test that **catches** each, then remove the bug:
1. Remove the atomic `WHERE status='WAITING'` from `claim` and show the concurrency test failing (double-called patient).
2. Remove the transition check so COMPLETED can go back to WAITING.
3. Call `datetime.now()` inside the service so tests become time-dependent.
Document each in `docs/DEFECTS.md` with what the test reported.

### 5. Load check
`scripts/load_test.py`: register 500 patients and make 200 `call-next` calls over HTTP with a thread pool; print p50/p95 latency and any non-2xx responses (409/404 for legitimate reasons are counted separately).

## Tests

| Test | Req |
|---|---|
| `test_called_entry_expires_after_grace` | FR-13 |
| `test_called_entry_not_expired_before_grace` | FR-13 |
| `test_expire_writes_no_show_event` | FR-13, FR-10 |
| `test_effective_level_promotes_after_threshold` | FR-14 |
| `test_aging_disabled_when_zero` | FR-14 |
| `test_aged_routine_beats_fresh_urgent` | FR-14 |
| `test_extra_fields_rejected_422` | NFR-06 |
| `test_malformed_json_returns_422` | NFR-06 |
| `test_startup_with_empty_db` | NFR-07 |
| `test_concurrency_50_parallel_calls_no_duplicates` | NFR-02 |
| `test_no_personal_fields_anywhere_in_schema` (inspect table columns) | NFR-03 |

## GATE 6

- [ ] Gates 0-5 tests pass
- [ ] Coverage: `domain.py` 100%, services at least 85% (`pytest --cov=app/services --cov=app/domain`)
- [ ] `ruff check .` clean
- [ ] Concurrency test passes 10 consecutive runs
- [ ] Load script run, results saved in `docs/LOAD_RESULTS.md`; p95 under 300 ms
- [ ] All three injected failures caught by tests and logged in `docs/DEFECTS.md`
- [ ] Traceability matrix generated; every Must requirement has a test
- [ ] `git tag phase-6-pass`

## Portfolio evidence
Quality checklist (item 10), failure-injection notes (item 11 input), risk register updates, sprint 4 reflection data.
