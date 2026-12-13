# Defect Log

| ID | Phase | Description / symptom | Root cause | Fix | Test added |
|---|---:|---|---|---|---|

| D-001 | 0 | Pytest collection could not import `app.main` when using the virtualenv executable. | The console-script invocation did not expose the checkout root on the import path in this environment. | Added `pythonpath = .` to pytest configuration. | Existing `tests/integration/test_health.py` now exercises collection and health route. |
| D-002 | 1 | Initial repository tests expected insert-time uniqueness to fail at commit and queried pending status changes without flushing. | Repository intentionally flushes inserts; test session disables autoflush, matching the project fixture. | Assert uniqueness around repository insertion and explicitly flush changed ORM state before querying. | Updated `tests/integration/test_repository.py` cases for uniqueness, waiting filter, and active doctor lookup. |
| D-003 | 0 (reverification) | Ruff rejected `Depends(get_db)` as a function default in the existing API service dependency (`B008`). | The dependency was written using a default-value form Ruff forbids. | Express the injected session using `Annotated[Session, Depends(get_db)]`; retain the same FastAPI dependency behavior. | Added `test_swagger_docs_and_openapi_load` in `tests/integration/test_health.py`; `ruff check .` confirms the lint regression is cleared. |
