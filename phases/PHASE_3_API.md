# Phase 3: REST API

**Goal:** expose the service over HTTP with validation and consistent errors.
**Prerequisite:** GATE 2 passed. **Sprint 2.**

## Tasks

1. `app/schemas.py` (Pydantic v2)
   ```python
   from datetime import datetime
   from pydantic import BaseModel, ConfigDict, Field
   from app.enums import TriageLevel

   class PatientCreate(BaseModel):
       triage_level: TriageLevel

   class CallNext(BaseModel):
       doctor_id: int = Field(gt=0)

   class EntryOut(BaseModel):
       model_config = ConfigDict(from_attributes=True)
       id: int
       ticket_code: str
       triage_level: int
       status: str
       doctor_id: int | None
       arrived_at: datetime
       called_at: datetime | None
       started_at: datetime | None
       completed_at: datetime | None
   ```
2. `app/api/*.py` routers: `patients.py`, `queue.py`, `doctors.py`. Each handler: build `QueueService(db)`, call one method, return `EntryOut`. **No ORM queries inside routers.**
3. Dependency `get_service(db=Depends(get_db))` so tests can override the clock.
4. Global exception handlers in `main.py`:
   ```python
   from fastapi.responses import JSONResponse
   from app.errors import QueueError, NotFound, QueueEmpty

   STATUS = {"NOT_FOUND": 404, "QUEUE_EMPTY": 404, "INVALID_TRANSITION": 409, "DOCTOR_BUSY": 409}

   @app.exception_handler(QueueError)
   async def queue_error_handler(request, exc: QueueError):
       return JSONResponse(
           status_code=STATUS.get(exc.code, 400),
           content={"error": {"code": exc.code, "message": str(exc)}},
       )
   ```
5. Startup: `init_db()` and seed two doctors if none exist (`Doctor 1`, `Doctor 2`).
6. Serve `app/static` with `StaticFiles` (used from Phase 4).
7. Implement every endpoint marked "Phase 3" in `docs/API_SPEC.md` (all except stats, stream, dev/synthetic).

## Tests (`tests/integration/test_api.py`, TestClient + temp DB)

| Test | Expect | Req |
|---|---|---|
| `test_register_returns_201_with_ticket` | 201, code `R-001` | FR-01 |
| `test_register_invalid_triage_422` | 422 for level 9 and missing body | FR-01 |
| `test_queue_listed_in_priority_order` | E, U, R order | FR-03 |
| `test_call_next_returns_highest_priority` | 200 | FR-04 |
| `test_call_next_empty_404_queue_empty` | code `QUEUE_EMPTY` | FR-04 |
| `test_call_next_unknown_doctor_404` | | FR-04 |
| `test_busy_doctor_409` | code `DOCTOR_BUSY` | FR-05 |
| `test_start_complete_flow` | statuses progress | FR-06 |
| `test_complete_waiting_entry_409` | `INVALID_TRANSITION` | FR-09 |
| `test_no_show_and_cancel_endpoints` | | FR-07, FR-08 |
| `test_unknown_entry_404` | | FR-09 |
| `test_error_body_shape_consistent` | all errors have `error.code` + `message` | NFR-06 |
| `test_response_has_no_pii_fields` | keys limited to schema | NFR-03 |
| `test_snapshot_shape` | `now_serving`, `next` list | FR-11 |

Also run a quick manual pass in Swagger (`/docs`): register 3 patients, call next, start, complete.

## GATE 3

- [ ] Gates 0-2 tests pass
- [ ] Every Phase 3 test passes
- [ ] Every Must FR from FR-01 to FR-10 appears in at least one test docstring
- [ ] Routers contain no `session.query` / `select(` calls
- [ ] Swagger manual pass completed and screenshotted
- [ ] `API_SPEC.md` matches reality
- [ ] `git tag phase-3-pass`

## Portfolio evidence
Swagger screenshots, API test report, updated sequence/flow diagram.
