"""Pure queue-priority and state-machine tests."""

from datetime import datetime, timedelta
from types import SimpleNamespace

import pytest

from app.domain import ALLOWED, assert_transition, format_ticket, pick_next
from app.enums import Status, TriageLevel
from app.errors import InvalidTransition


def _candidate(triage: int, minutes: int, entry_id: int) -> SimpleNamespace:
    return SimpleNamespace(
        triage_level=triage,
        arrived_at=datetime(2026, 1, 1, 9) + timedelta(minutes=minutes),
        id=entry_id,
    )


def test_emergency_before_urgent_before_routine() -> None:
    """FR-03: triage level dominates arrival time."""
    routine = _candidate(3, 0, 1)
    urgent = _candidate(2, 1, 2)
    emergency = _candidate(1, 2, 3)
    assert pick_next([routine, urgent, emergency]) is emergency


def test_fifo_within_same_level() -> None:
    """FR-03: earlier arrival wins within one triage level."""
    later = _candidate(2, 2, 1)
    earlier = _candidate(2, 1, 2)
    assert pick_next([later, earlier]) is earlier


def test_tie_broken_by_id() -> None:
    """FR-03: lower id is deterministic for equal priority and arrival."""
    newer_id = _candidate(1, 0, 2)
    lower_id = _candidate(1, 0, 1)
    assert pick_next([newer_id, lower_id]) is lower_id


def test_pick_next_empty_returns_none() -> None:
    """FR-04: no waiting entries produces no candidate."""
    assert pick_next([]) is None


def test_every_allowed_transition_passes() -> None:
    """FR-09: every explicitly allowed transition is accepted."""
    for current, targets in ALLOWED.items():
        for new in targets:
            assert_transition(current, new)


def test_every_other_transition_raises() -> None:
    """FR-09: each unspecified lifecycle transition is rejected."""
    for current in Status:
        for new in Status:
            if new not in ALLOWED[current]:
                with pytest.raises(InvalidTransition):
                    assert_transition(current, new)


def test_terminal_states_have_no_exits() -> None:
    """FR-09: completed, no-show, and cancelled are terminal."""
    for state in (Status.COMPLETED, Status.NO_SHOW, Status.CANCELLED):
        assert ALLOWED[state] == set()


def test_ticket_format_pads_to_three_digits() -> None:
    """FR-02: ticket code uses triage prefix and a three-digit sequence."""
    assert format_ticket(TriageLevel.EMERGENCY, 1) == "E-001"
    assert format_ticket(TriageLevel.URGENT, 14) == "U-014"
    assert format_ticket(TriageLevel.ROUTINE, 103) == "R-103"
