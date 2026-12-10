# Defect Log

| ID | Phase | Description / symptom | Root cause | Fix | Test added |
|---|---:|---|---|---|---|

| D-001 | 0 | Pytest collection could not import `app.main` when using the virtualenv executable. | The console-script invocation did not expose the checkout root on the import path in this environment. | Added `pythonpath = .` to pytest configuration. | Existing `tests/integration/test_health.py` now exercises collection and health route. |
| D-002 | 1 | Initial repository tests expected insert-time uniqueness to fail at commit and queried pending status changes without flushing. | Repository intentionally flushes inserts; test session disables autoflush, matching the project fixture. | Assert uniqueness around repository insertion and explicitly flush changed ORM state before querying. | Updated `tests/integration/test_repository.py` cases for uniqueness, waiting filter, and active doctor lookup. |
