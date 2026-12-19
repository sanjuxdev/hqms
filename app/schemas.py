"""Pydantic request and response schemas for the public API."""

from datetime import datetime, timezone
from typing import Annotated, Any

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    PlainSerializer,
    field_validator,
    model_validator,
)

from app.enums import PatientGender, ScenarioName, SimActionType, SimulationMode, TriageLevel


def _serialize_utc(value: datetime) -> str:
    """Serialize naive UTC datetimes with a trailing Z for browser parsing."""
    if value.tzinfo is None:
        return f"{value.isoformat()}Z"
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


UTCDatetime = Annotated[
    datetime,
    PlainSerializer(_serialize_utc, return_type=str, when_used="json"),
]


class PatientCreate(BaseModel):
    """Patient registration request; triage plus optional avatar gender and auto-routing."""

    model_config = ConfigDict(extra="forbid")

    triage_level: TriageLevel
    gender: PatientGender = PatientGender.OTHER
    auto_route: bool = False


class CallNext(BaseModel):
    """Request body identifying the calling doctor."""

    model_config = ConfigDict(extra="forbid")

    doctor_id: int = Field(gt=0, strict=True)


class EntryOut(BaseModel):
    """Public queue entry without patient-identifying fields."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    ticket_code: str
    triage_level: int
    status: str
    doctor_id: int | None
    patient_gender: PatientGender
    is_simulation: bool = False
    source: str | None = None
    arrived_at: UTCDatetime
    called_at: UTCDatetime | None
    started_at: UTCDatetime | None
    completed_at: UTCDatetime | None


class DoctorOut(BaseModel):
    """Doctor label, specialist profile, and current active queue entry."""

    id: int
    name: str
    is_active: bool
    current_entry: EntryOut | None
    display_name: str | None = None
    designation: str | None = None
    department: str | None = None
    avatar_url: str | None = None
    experience_years: int | None = None
    bio: str | None = None


class DoctorDirectoryOut(BaseModel):
    """Public specialist directory entry without patient-identifying data."""

    id: int
    name: str
    display_name: str
    designation: str
    department: str
    avatar_url: str
    experience_years: int
    bio: str
    is_active: bool
    is_busy: bool = False


class SyntheticCreate(BaseModel):
    """Development-only synthetic traffic request."""

    model_config = ConfigDict(extra="forbid")

    count: int = Field(ge=0, le=5000, strict=True)
    seed: int = Field(default=42, strict=True)


class SnapshotOut(BaseModel):
    """Now-serving entries and next waiting entries."""

    now_serving: list[EntryOut]
    next: list[EntryOut]


class EventOut(BaseModel):
    """Append-only audit event response with UTC Z timestamp."""

    id: int
    entry_id: int
    event_type: str
    from_status: str | None
    to_status: str
    doctor_id: int | None
    detail: str | None = None
    occurred_at: UTCDatetime


class PriorityOverride(BaseModel):
    """Admin-only triage override for a waiting ticket."""

    model_config = ConfigDict(extra="forbid")

    triage_level: int = Field(ge=1, le=3, strict=True)


class HourlyStatOut(BaseModel):
    """Hourly arrival and completion counts with UTC Z hour bucket."""

    hour: str
    arrivals: int
    completions: int

    @field_validator("hour")
    @classmethod
    def _ensure_utc_z(cls, value: str) -> str:
        """Append trailing Z to naive-UTC ISO hour strings."""
        return value if value.endswith("Z") else f"{value}Z"


class SimSessionCreate(BaseModel):
    """Request payload to create an isolated simulation session."""

    model_config = ConfigDict(extra="forbid")

    scenario: ScenarioName
    seed: int = Field(default=42, ge=-2_147_483_648, le=2_147_483_647, strict=True)
    mode: SimulationMode = SimulationMode.AUTOPLAY


class SimModeUpdate(BaseModel):
    """Request payload to switch simulation execution mode."""

    model_config = ConfigDict(extra="forbid")

    mode: SimulationMode


class SimStepRequest(BaseModel):
    """Request payload to advance a simulation session's virtual clock."""

    model_config = ConfigDict(extra="forbid")

    minutes: int = Field(gt=0, le=720, strict=True)


class SimActionRequest(BaseModel):
    """Request payload to inject a manual/mixed action into a simulation session."""

    model_config = ConfigDict(extra="forbid")

    action: SimActionType
    triage_level: TriageLevel | None = None
    doctor_id: int | None = Field(default=None, gt=0, strict=True)
    entry_id: int | None = Field(default=None, gt=0, strict=True)
    name: str | None = Field(default=None, strict=True)

    @field_validator("triage_level", mode="before")
    @classmethod
    def _validate_strict_triage(cls, value: Any) -> TriageLevel | None:
        """Reject boolean, string, and non-integer coercions for triage_level."""
        if value is None:
            return None
        if isinstance(value, bool) or not isinstance(value, int):
            raise ValueError("triage_level must be an integer (1, 2, or 3)")
        return TriageLevel(value)

    @field_validator("name")
    @classmethod
    def _validate_doctor_name(cls, value: str | None) -> str | None:
        """Strip doctor names and require 1..50 non-whitespace characters."""
        if value is None:
            return None
        stripped = value.strip()
        if not 1 <= len(stripped) <= 50:
            raise ValueError("name must be between 1 and 50 non-whitespace characters")
        return stripped

    @model_validator(mode="after")
    def _validate_action_fields(self) -> "SimActionRequest":
        """Enforce required and disallowed fields per simulation action type."""
        if self.action is SimActionType.ADD_PATIENT:
            if self.triage_level is None:
                raise ValueError("triage_level is required for add_patient")
            if self.doctor_id is not None or self.entry_id is not None or self.name is not None:
                raise ValueError("add_patient only accepts triage_level")
        elif self.action is SimActionType.ADD_DOCTOR:
            if (
                self.triage_level is not None
                or self.doctor_id is not None
                or self.entry_id is not None
            ):
                raise ValueError("add_doctor only accepts optional name")
        elif self.action in (SimActionType.REMOVE_DOCTOR, SimActionType.CALL_NEXT):
            if self.doctor_id is None:
                raise ValueError(f"doctor_id is required for {self.action.value}")
            if self.triage_level is not None or self.entry_id is not None or self.name is not None:
                raise ValueError(f"{self.action.value} only accepts doctor_id")
        elif self.action in (
            SimActionType.START,
            SimActionType.COMPLETE,
            SimActionType.NO_SHOW,
        ):
            if self.entry_id is None:
                raise ValueError(f"entry_id is required for {self.action.value}")
            if self.triage_level is not None or self.doctor_id is not None or self.name is not None:
                raise ValueError(f"{self.action.value} only accepts entry_id")
        return self


class SimSessionOut(BaseModel):
    """Full live state snapshot of an isolated simulation session."""

    session_id: str
    scenario: ScenarioName
    seed: int
    mode: SimulationMode
    virtual_time: UTCDatetime
    elapsed_minutes: int
    doctors: list[DoctorOut]
    waiting: list[EntryOut]
    active_entries: list[EntryOut]
    metrics: dict[str, Any]
    events: list[EventOut]


class SimActionOut(BaseModel):
    """Result of applying a simulation action along with updated session state."""

    action: SimActionType
    entry: EntryOut | None
    doctor: DoctorOut | None
    state: SimSessionOut


class SimulationRunOut(BaseModel):
    """Saved aggregate simulation run summary stored in the main database."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    scenario: ScenarioName
    seed: int
    simulated_minutes: int
    final_virtual_time: UTCDatetime
    metrics: dict[str, Any]
    created_at: UTCDatetime


class LoginRequest(BaseModel):
    """Shared sign-in with either an email or a username and a password."""

    model_config = ConfigDict(extra="forbid")

    email: str | None = Field(default=None, max_length=255)
    username: str | None = Field(default=None, max_length=64)
    password: str = Field(min_length=1, max_length=256)

    @model_validator(mode="after")
    def _require_identifier(self) -> "LoginRequest":
        """Require exactly one of email or username."""
        if bool(self.email) == bool(self.username):
            raise ValueError("Provide exactly one of email or username")
        return self


class PatientRegisterRequest(BaseModel):
    """Public patient account creation with no personal identifying fields."""

    model_config = ConfigDict(extra="forbid")

    username: str = Field(min_length=3, max_length=64)
    password: str = Field(min_length=8, max_length=256)


class AuthUserOut(BaseModel):
    """Current authenticated identity and effective capabilities."""

    id: str
    username: str
    email: str | None
    role: str
    doctor_id: int | None
    is_active: bool
    permissions: list[str]
    avatar_url: str | None = None


class DemoAccountOut(BaseModel):
    """One click-to-fill demo sign-in shown only when HQMS_DEV=1."""

    username: str
    role: str
    label: str
    description: str


class DemoAccountsOut(BaseModel):
    """Demo sign-in catalogue; empty in production."""

    enabled: bool
    password: str
    accounts: list[DemoAccountOut]


class ChangePasswordRequest(BaseModel):
    """Local password rotation request."""

    model_config = ConfigDict(extra="forbid")

    current_password: str = Field(min_length=1, max_length=256)
    new_password: str = Field(min_length=8, max_length=256)


class SessionOut(BaseModel):
    """A user's own live session, without token hashes."""

    id: str
    created_at: UTCDatetime
    last_seen_at: UTCDatetime
    expires_at: UTCDatetime
    current: bool


class UserOut(BaseModel):
    """Staff account projection for the administration table."""

    id: str
    username: str
    email: str | None
    role: str
    doctor_id: int | None
    is_active: bool
    created_at: UTCDatetime
    last_login_at: UTCDatetime | None
    active_sessions: int
    avatar_url: str | None = None


class UserPageOut(BaseModel):
    """Paginated staff account list."""

    items: list[UserOut]
    total: int
    limit: int
    offset: int


class UserCreate(BaseModel):
    """Create a staff account; omit password to receive a one-time temp password."""

    model_config = ConfigDict(extra="forbid")

    username: str = Field(min_length=3, max_length=64)
    email: str | None = Field(default=None, max_length=255)
    role: str
    doctor_id: int | None = Field(default=None, gt=0, strict=True)
    password: str | None = Field(default=None, min_length=8, max_length=256)
    is_active: bool = True


class UserUpdate(BaseModel):
    """Change a staff account's role, doctor link, email, or active flag."""

    model_config = ConfigDict(extra="forbid")

    role: str | None = None
    email: str | None = Field(default=None, max_length=255)
    doctor_id: int | None = Field(default=None, gt=0, strict=True)
    is_active: bool | None = None


class TempPasswordOut(BaseModel):
    """One-time local password; never logged or stored in plaintext."""

    temp_password: str


class DoctorCreate(BaseModel):
    """Create a doctor/room."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=50)
    is_active: bool = True


class DoctorUpdate(BaseModel):
    """Rename or toggle a doctor/room."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=50)
    is_active: bool | None = None


class DoctorAdminOut(BaseModel):
    """Doctor administration projection."""

    id: int
    name: str
    is_active: bool


class SettingsOut(BaseModel):
    """Effective runtime settings."""

    clinic_name: str
    display_message: str
    display_chime: bool
    grace_minutes: int
    aging_minutes: int


class PublicSettingsOut(BaseModel):
    """Privacy-safe settings the public waiting-room display may read."""

    clinic_name: str
    display_message: str
    display_chime: bool


class SettingsUpdate(BaseModel):
    """Partial runtime settings update."""

    model_config = ConfigDict(extra="forbid")

    clinic_name: str | None = None
    display_message: str | None = None
    display_chime: bool | None = None
    grace_minutes: int | None = None
    aging_minutes: int | None = None


class AuthEventOut(BaseModel):
    """Append-only authentication audit event."""

    id: int
    event_type: str
    actor_user_id: str | None
    target_user_id: str | None
    detail: str | None
    occurred_at: UTCDatetime


class AuthEventPageOut(BaseModel):
    """Paginated authentication audit list."""

    items: list[AuthEventOut]
    total: int
    limit: int
    offset: int


class EntryDetailOut(EntryOut):
    """Queue entry plus its append-only event timeline."""

    events: list[EventOut]


class EventPageOut(BaseModel):
    """Paginated append-only queue audit list."""

    items: list[EventOut]
    total: int
    limit: int
    offset: int


class EntryPageOut(BaseModel):
    """Paginated queue entry history."""

    items: list[EntryOut]
    total: int
    limit: int
    offset: int


class AutoSimStepRequest(BaseModel):
    """Request to run one patient arrival + assessment + allocation step."""

    model_config = ConfigDict(extra="forbid")

    session_id: str = Field(min_length=1, max_length=40)
    step_index: int = Field(ge=0, strict=True)
    scenario: str | None = Field(default=None, max_length=40)
    floor: int | None = Field(default=None, ge=1, le=5, strict=True)


class AutoSimAssessmentOut(BaseModel):
    """Structured condition assessment result for a simulated patient."""

    patient_id: str
    condition: str
    priority: str
    triage_level: int
    assessment_status: str
    room_requirements: list[str]
    reason: str


class AutoSimLifecycleUpdateOut(BaseModel):
    """Room lifecycle transition executed during an auto-simulation step."""

    ticket_code: str
    status: str
    room_name: str | None = None
    room_title: str | None = None
    room_code: str | None = None


class AutoSimStepOut(BaseModel):
    """Result of one automated patient arrival and room allocation step."""

    scenario: str = "standard"
    scenario_title: str = "Standard"
    step_index: int
    total_steps: int
    patient_id: str
    age: int
    symptom: str
    entry: EntryOut
    assessment: AutoSimAssessmentOut
    assigned_room: str | None
    assigned_room_id: int | None = None
    assigned_room_title: str | None = None
    assigned_room_code: str | None = None
    predecessor_ticket: str | None
    predecessor_room: str | None
    predecessor_room_title: str | None = None
    predecessor_room_code: str | None = None
    inherited_room: bool
    routing_reason: str | None = None
    lifecycle_updates: list[AutoSimLifecycleUpdateOut] = Field(default_factory=list)
    waiting_count: int = 0
    waiting_capacity: int = 36
    occupied_rooms: int = 0
    total_active_rooms: int = 0


class AutoSimResetOut(BaseModel):
    """Summary of simulation entries cleared on reset."""

    cleared: int


class AutoSimScenarioOut(BaseModel):
    """Metadata describing the deterministic automated simulation scenario."""

    scenario: str = "standard"
    title: str = "Standard Clinic Flow"
    description: str = ""
    total_patients: int
    patients: list[dict[str, Any]]
    scenarios: list[dict[str, Any]] = Field(default_factory=list)
