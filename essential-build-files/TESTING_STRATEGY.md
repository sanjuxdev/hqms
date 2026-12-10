# Testing Strategy

## Pyramid

| Level | Folder | Needs DB | Needs HTTP | Purpose |
|---|---|---|---|---|
| Unit | `tests/unit` | No | No | Pure domain rules, analytics math |
| Integration | `tests/integration` | Yes (SQLite) | Yes (TestClient) | Service + repo + API behaviour |
| End-to-end / UAT | `tests/e2e` + manual script | Yes | Browser | Real user flows |

Rough ratio: 60% unit, 30% integration, 10% e2e.

## Gate rules (the "must pass before next phase" rule)
1. All tests for the phase pass; **zero skipped without a written reason**.
2. All earlier phases' tests still pass (regression).
3. `ruff check .` is clean.
4. Coverage threshold for that phase is met (stated in the phase file).
5. Manual checklist items are ticked and dated.
6. Commit, then `git tag phase-N-pass`.

If a gate fails: fix, re-run the **whole** suite, do not move on.

## Fixtures (`tests/conftest.py`)
- `session`: fresh in-memory SQLite per test, tables created and dropped.
- `clock`: a controllable fake clock object with `.now` and `.advance(minutes=...)`.
- `service`: `QueueService(session, clock=clock)`.
- `client`: `TestClient(app)` with `get_db` and clock overridden.
- `doctors`: two seeded doctors.

```python
# fake clock example
from datetime import datetime, timedelta
class FakeClock:
    def __init__(self, start=datetime(2026, 1, 12, 9, 0, 0)):
        self.now = start
    def __call__(self):
        return self.now
    def advance(self, **kw):
        self.now += timedelta(**kw)
```

## Traceability
Each test docstring starts with the requirement ID. At the end, generate the matrix:

```bash
grep -rhoE "(FR|NFR)-[0-9]+" tests | sort | uniq -c
```
Every Must requirement must appear at least once. Paste this into the quality checklist.

## Commands

```bash
pytest -q                                  # everything
pytest tests/unit -q                       # fast loop
pytest --cov=app --cov-report=term-missing # coverage
ruff check .
```

## Defect log
Keep `docs/DEFECTS.md` with: ID, phase found, description, root cause, fix, test added. This feeds the sprint reflection and the failure case study.
