"""Pure deterministic queue state and priority rules."""

from collections.abc import Iterable
from typing import Protocol

from app.enums import Status, TriageLevel
from app.errors import InvalidTransition


class QueueCandidate(Protocol):
    """Minimum fields required to select the next queue entry."""

    triage_level: int
    arrived_at: object
    id: int


ALLOWED: dict[Status, set[Status]] = {
    Status.WAITING: {Status.CALLED, Status.CANCELLED},
    Status.CALLED: {Status.IN_SERVICE, Status.NO_SHOW},
    Status.IN_SERVICE: {Status.COMPLETED},
    Status.COMPLETED: set(),
    Status.NO_SHOW: set(),
    Status.CANCELLED: set(),
}

PREFIX = {
    TriageLevel.EMERGENCY: "E",
    TriageLevel.URGENT: "U",
    TriageLevel.ROUTINE: "R",
}


def assert_transition(current: Status, new: Status) -> None:
    """FR-09: allow only state transitions declared in ALLOWED."""
    if new not in ALLOWED[current]:
        raise InvalidTransition(f"Cannot go from {current.value} to {new.value}")


def pick_next(waiting: Iterable[QueueCandidate]) -> QueueCandidate | None:
    """FR-03: prioritize triage, then FIFO, then lower entry id."""
    return min(
        waiting,
        key=lambda entry: (entry.triage_level, entry.arrived_at, entry.id),
        default=None,
    )


def format_ticket(triage: TriageLevel, seq: int) -> str:
    """FR-02: format a readable prefix and zero-padded daily sequence."""
    return f"{PREFIX[triage]}-{seq:03d}"
