"""Domain enumeration values persisted by HQMS."""

from enum import Enum, IntEnum


class TriageLevel(IntEnum):
    """Patient triage priority; lower numeric values are more urgent."""

    EMERGENCY = 1
    URGENT = 2
    ROUTINE = 3


class Status(str, Enum):
    """Queue entry lifecycle states."""

    WAITING = "WAITING"
    CALLED = "CALLED"
    IN_SERVICE = "IN_SERVICE"
    COMPLETED = "COMPLETED"
    NO_SHOW = "NO_SHOW"
    CANCELLED = "CANCELLED"


class EventType(str, Enum):
    """Immutable audit event kinds."""

    ARRIVED = "ARRIVED"
    CALLED = "CALLED"
    STARTED = "STARTED"
    COMPLETED = "COMPLETED"
    NO_SHOW = "NO_SHOW"
    CANCELLED = "CANCELLED"
