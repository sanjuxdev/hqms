"""Pure queue-priority and state-machine tests."""

from datetime import datetime, timedelta
from types import SimpleNamespace

import pytest

from app.domain import (
    ALLOWED,
    assert_transition,
    effective_level,
    format_ticket,
    pick_next,
)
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


def test_effective_level_promotes_after_threshold() -> None:
    """FR-14: routine promotes at each full aging interval, capped at emergency."""
    arrival = datetime(2026, 1, 1, 9)
    assert effective_level(3, arrival, arrival + timedelta(minutes=59), 60) == 3
    assert effective_level(3, arrival, arrival + timedelta(minutes=60), 60) == 2
    assert effective_level(3, arrival, arrival + timedelta(minutes=120), 60) == 1
    assert effective_level(3, arrival, arrival + timedelta(minutes=300), 60) == 1


def test_aging_disabled_when_zero() -> None:
    """FR-14: zero aging preserves the original triage classification."""
    arrival = datetime(2026, 1, 1, 9)
    assert effective_level(3, arrival, arrival + timedelta(days=3), 0) == 3
    assert effective_level(2, arrival, arrival + timedelta(days=3), 0) == 2


def test_aged_routine_beats_fresh_urgent() -> None:
    """FR-14: a routine waiting one interval ties urgent and wins FIFO."""
    arrival = datetime(2026, 1, 1, 9)
    routine = SimpleNamespace(triage_level=3, arrived_at=arrival, id=1)
    urgent = SimpleNamespace(triage_level=2, arrived_at=arrival + timedelta(minutes=61), id=2)
    assert pick_next([urgent, routine], arrival + timedelta(minutes=61), 60) is routine


def test_pick_next_rejects_aging_without_clock_and_negative_interval() -> None:
    """FR-14: invalid aging configuration is rejected before candidate selection."""
    with pytest.raises(ValueError, match="now is required"):
        pick_next([_candidate(3, 0, 1)], aging_minutes=60)
    with pytest.raises(ValueError, match="non-negative"):
        pick_next([_candidate(3, 0, 1)], aging_minutes=-1)
    with pytest.raises(ValueError, match="non-negative"):
        effective_level(3, datetime(2026, 1, 1, 9), datetime(2026, 1, 1, 10), -1)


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


def test_real_emergency_beats_aged_routine_at_same_effective_level() -> None:
    """FR-03/FR-14: aging must never put a routine ticket ahead of a real emergency."""
    arrival = datetime(2026, 1, 1, 9)
    routine = SimpleNamespace(
        triage_level=3, arrived_at=arrival, id=1
    )
    emergency = SimpleNamespace(
        triage_level=1, arrived_at=arrival + timedelta(minutes=150), id=2
    )
    assert pick_next([routine, emergency], arrival + timedelta(minutes=165), 60) is emergency
