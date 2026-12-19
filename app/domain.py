"""Pure deterministic queue state and priority rules."""

from collections.abc import Iterable
from datetime import datetime
from typing import Protocol

from app.enums import Status, TriageLevel
from app.errors import InvalidTransition


class QueueCandidate(Protocol):
    """Minimum fields required to select the next queue entry."""

    triage_level: int
    arrived_at: datetime
    id: int


ALLOWED: dict[Status, set[Status]] = {
    Status.WAITING: {Status.CALLED, Status.CANCELLED},
    Status.CALLED: {Status.IN_SERVICE, Status.NO_SHOW, Status.WAITING},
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


def effective_level(
    triage_level: int, arrived_at: datetime, now: datetime, aging_minutes: int
) -> int:
    """FR-14: promote each waiting level once per aging interval, never above emergency."""
    if aging_minutes < 0:
        raise ValueError("aging_minutes must be non-negative")
    if aging_minutes == 0:
        return int(triage_level)
    waited = max(0.0, (now - arrived_at).total_seconds() / 60)
    promotions = int(waited // aging_minutes)
    return max(int(TriageLevel.EMERGENCY), int(triage_level) - promotions)


def pick_next(
    waiting: Iterable[QueueCandidate],
    now: datetime | None = None,
    aging_minutes: int = 0,
) -> QueueCandidate | None:
    """FR-03/FR-14: choose effective triage, then FIFO, then lower entry id."""
    if aging_minutes < 0:
        raise ValueError("aging_minutes must be non-negative")
    if aging_minutes and now is None:
        raise ValueError("now is required when aging is enabled")

    def priority_key(entry: QueueCandidate) -> tuple[int, int, datetime, int]:
        level = (
            effective_level(entry.triage_level, entry.arrived_at, now, aging_minutes)
            if now is not None
            else entry.triage_level
        )
        # An aged-up ticket may reach level 1, but a genuinely triaged emergency
        # must never be overtaken by it at the same effective level.
        aged_into_emergency = int(
            level == int(TriageLevel.EMERGENCY)
            and entry.triage_level != int(TriageLevel.EMERGENCY)
        )
        return (level, aged_into_emergency, entry.arrived_at, entry.id)

    return min(waiting, key=priority_key, default=None)


def format_ticket(triage: TriageLevel, seq: int) -> str:
    """FR-02: format a readable prefix and zero-padded daily sequence."""
    return f"{PREFIX[triage]}-{seq:03d}"
