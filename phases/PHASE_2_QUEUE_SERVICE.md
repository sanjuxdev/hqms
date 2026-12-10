# Phase 2: Domain Rules and Queue Service (the core)

**Goal:** all queue behaviour works and is proven correct **without HTTP**.
**Prerequisite:** GATE 1 passed. **Sprint 2.**

## Tasks

### 1. `app/errors.py`
```python
class QueueError(Exception):
    code = "QUEUE_ERROR"

class NotFound(QueueError):          code = "NOT_FOUND"
class InvalidTransition(QueueError): code = "INVALID_TRANSITION"
class DoctorBusy(QueueError):        code = "DOCTOR_BUSY"
class QueueEmpty(QueueError):        code = "QUEUE_EMPTY"
```

### 2. `app/domain.py` (pure, no project imports except enums/errors)
```python
from app.enums import Status, TriageLevel
from app.errors import InvalidTransition

ALLOWED = {
    Status.WAITING:    {Status.CALLED, Status.CANCELLED},
    Status.CALLED:     {Status.IN_SERVICE, Status.NO_SHOW},
    Status.IN_SERVICE: {Status.COMPLETED},
    Status.COMPLETED:  set(),
    Status.NO_SHOW:    set(),
    Status.CANCELLED:  set(),
}

PREFIX = {TriageLevel.EMERGENCY: "E", TriageLevel.URGENT: "U", TriageLevel.ROUTINE: "R"}

def assert_transition(current: Status, new: Status) -> None:
    """FR-09: only transitions in ALLOWED are legal."""
    if new not in ALLOWED[current]:
        raise InvalidTransition(f"Cannot go from {current.value} to {new.value}")

def pick_next(waiting):
    """FR-03: lowest triage number first, then earliest arrival, then lowest id."""
    return min(waiting, key=lambda e: (e.triage_level, e.arrived_at, e.id), default=None)

def format_ticket(triage: TriageLevel, seq: int) -> str:
    """FR-02: e.g. E-001."""
    return f"{PREFIX[triage]}-{seq:03d}"
```

### 3. `app/services/queue_service.py`

```python
from datetime import datetime, timezone
from app.domain import assert_transition, format_ticket, pick_next
from app.enums import EventType, Status, TriageLevel
from app.errors import DoctorBusy, NotFound, QueueEmpty
from app.repositories import QueueRepository

def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)

class QueueService:
    def __init__(self, session, clock=utcnow):
        self.session = session
        self.clock = clock
        self.repo = QueueRepository(session)

    def register(self, triage: TriageLevel):
        now = self.clock()
        patient = self.repo.add_patient(int(triage), now)
        seq = self.repo.count_prefix_today(format_ticket(triage, 0)[0], now.date()) + 1
        entry = self.repo.add_entry(patient.id, format_ticket(triage, seq), int(triage), now)
        self.repo.add_event(entry.id, EventType.ARRIVED, None, Status.WAITING, None, now)
        self.session.commit()
        return entry

    def call_next(self, doctor_id: int):
        doctor = self.repo.get_doctor(doctor_id)
        if doctor is None or not doctor.is_active:
            raise NotFound(f"Doctor {doctor_id} not found")
        if self.repo.doctor_active_entry(doctor_id):
            raise DoctorBusy(f"Doctor {doctor_id} already has a patient")
        for _ in range(3):                           # retry if another doctor wins the race
            candidate = pick_next(self.repo.list_waiting())
            if candidate is None:
                raise QueueEmpty("No patients waiting")
            now = self.clock()
            # atomic: UPDATE ... WHERE id=:id AND status='WAITING'; returns rowcount
            if self.repo.claim(candidate.id, doctor_id, now):
                self.repo.add_event(candidate.id, EventType.CALLED,
                                    Status.WAITING, Status.CALLED, doctor_id, now)
                self.session.commit()
                return self.repo.get_entry(candidate.id)
            self.session.rollback()
        raise QueueEmpty("Could not claim a patient, try again")

    def start(self, entry_id): return self._move(entry_id, Status.IN_SERVICE, EventType.STARTED)
    def complete(self, entry_id): return self._move(entry_id, Status.COMPLETED, EventType.COMPLETED)
    def no_show(self, entry_id): return self._move(entry_id, Status.NO_SHOW, EventType.NO_SHOW)
    def cancel(self, entry_id): return self._move(entry_id, Status.CANCELLED, EventType.CANCELLED)

    def _move(self, entry_id, new: Status, event: EventType):
        entry = self.repo.get_entry(entry_id)
        if entry is None:
            raise NotFound(f"Entry {entry_id} not found")
        current = Status(entry.status)
        assert_transition(current, new)               # raises InvalidTransition
        now = self.clock()
        self.repo.set_status(entry, new, now)         # sets status + matching timestamp column
        self.repo.add_event(entry.id, event, current, new, entry.doctor_id, now)
        self.session.commit()
        return entry
```

Repository additions: `claim(entry_id, doctor_id, now)` using `update(QueueEntry).where(id==..., status=="WAITING").values(status="CALLED", doctor_id=..., called_at=now)` and returning `result.rowcount == 1`; `set_status(entry, new, now)` setting `started_at` / `completed_at` as appropriate; `get_doctor`.

## Tests to write

### `tests/unit/test_domain.py` (no DB)
| Test | Req |
|---|---|
| `test_emergency_before_urgent_before_routine` | FR-03 |
| `test_fifo_within_same_level` | FR-03 |
| `test_tie_broken_by_id` | FR-03 |
| `test_pick_next_empty_returns_none` | FR-04 |
| `test_every_allowed_transition_passes` (loop over ALLOWED) | FR-09 |
| `test_every_other_transition_raises` (all 36 pairs minus allowed) | FR-09 |
| `test_terminal_states_have_no_exits` | FR-09 |
| `test_ticket_format_pads_to_three_digits` | FR-02 |

### `tests/integration/test_queue_service.py` (FakeClock)
| Test | Req |
|---|---|
| `test_register_creates_entry_and_arrived_event` | FR-01, FR-10 |
| `test_ticket_sequence_increments_per_prefix` | FR-02 |
| `test_ticket_sequence_resets_next_day` | FR-02 |
| `test_call_next_picks_emergency_over_older_routine` | FR-03, FR-04 |
| `test_call_next_sets_doctor_and_called_at` | FR-04 |
| `test_call_next_empty_raises_queue_empty` | FR-04 |
| `test_busy_doctor_cannot_call_again` | FR-05 |
| `test_two_doctors_never_get_same_patient` | FR-05 |
| `test_full_happy_path_all_timestamps_ordered` | FR-06 |
| `test_start_before_call_raises` | FR-09 |
| `test_complete_without_start_raises` | FR-09 |
| `test_no_show_only_from_called` | FR-07 |
| `test_cancel_only_from_waiting` | FR-08 |
| `test_every_transition_writes_one_event` | FR-10 |
| `test_unknown_entry_raises_not_found` | FR-09 |

### `tests/integration/test_concurrency.py` (NFR-02)
Use a **temp-file SQLite DB** (not in-memory), seed 20 waiting entries and 5 doctors, then run `call_next` from 5 threads x 4 rounds, each thread with its own session. Assert: no entry has two doctors, the number of CALLED entries equals the number of successful calls, and the event log has exactly one CALLED event per called entry.

## GATE 2

- [ ] Gates 0 and 1 tests still pass
- [ ] All tests above exist and pass
- [ ] Coverage of `domain.py` 100%, `services/queue_service.py` at least 90%
- [ ] Concurrency test passes 10 times in a row (`for i in $(seq 10); do pytest tests/integration/test_concurrency.py || break; done`)
- [ ] `domain.py` has no imports from `sqlalchemy` or `fastapi`
- [ ] No `datetime.now()` outside `utcnow()`
- [ ] `git tag phase-2-pass`

## Portfolio evidence
State diagram (behavioural model), class diagram draft, first unit-test report for the quality checklist.
