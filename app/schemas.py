"""Pydantic request and response schemas for the public API."""

from datetime import datetime, timezone
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, PlainSerializer, field_validator

from app.enums import TriageLevel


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
    """Patient registration request; only the triage level is accepted."""

    model_config = ConfigDict(extra="forbid")

    triage_level: TriageLevel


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
    arrived_at: UTCDatetime
    called_at: UTCDatetime | None
    started_at: UTCDatetime | None
    completed_at: UTCDatetime | None


class DoctorOut(BaseModel):
    """Doctor label and current active queue entry."""

    id: int
    name: str
    is_active: bool
    current_entry: EntryOut | None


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
    occurred_at: UTCDatetime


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
