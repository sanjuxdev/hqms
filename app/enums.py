"""Domain enumeration values persisted by HQMS."""

from enum import Enum, IntEnum


class TriageLevel(IntEnum):
    """Patient triage priority; lower numeric values are more urgent."""

    EMERGENCY = 1
    URGENT = 2
    ROUTINE = 3


class PatientGender(str, Enum):
    """Synthetic gender label for generic live waiting-room avatars."""

    FEMALE = "FEMALE"
    MALE = "MALE"
    OTHER = "OTHER"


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
    PRIORITY_CHANGED = "PRIORITY_CHANGED"
    PREEMPTED = "PREEMPTED"


class ScenarioName(str, Enum):
    """Supported deterministic simulation scenarios."""

    OPD_DAY = "opd_day"
    SURGE = "surge"
    STAFFING = "staffing"
    NO_SHOW_AGING = "no_show_aging"
    FULL_DAY = "full_day"


class SimulationMode(str, Enum):
    """Execution mode for simulation sessions."""

    AUTOPLAY = "autoplay"
    MANUAL = "manual"
    MIXED = "mixed"


class SimActionType(str, Enum):
    """Allowed manual/mixed simulation actions."""

    ADD_PATIENT = "add_patient"
    ADD_DOCTOR = "add_doctor"
    REMOVE_DOCTOR = "remove_doctor"
    CALL_NEXT = "call_next"
    START = "start"
    COMPLETE = "complete"
    NO_SHOW = "no_show"
