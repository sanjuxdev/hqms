"""Runtime operational settings with validation and audit."""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.config import settings
from app.errors import Conflict, InvalidInput, NotFound
from app.models import User
from app.repositories import AuthEventRepository, QueueRepository, SettingsRepository
from app.services.queue_service import utcnow

SETTING_DEFAULTS: dict[str, Any] = {
    "clinic_name": "Hospital Queue Management",
    "display_message": "Please listen for your ticket code.",
    "display_chime": False,
}
EDITABLE_KEYS = {
    "clinic_name": "str",
    "display_message": "str",
    "display_chime": "bool",
    "grace_minutes": "int",
    "aging_minutes": "int",
}


class SettingsService:
    """Read and update validated runtime settings; queue thresholds fall back to env."""

    def __init__(self, session: Session, *, clock=utcnow) -> None:
        self.session = session
        self.clock = clock
        self.repo = SettingsRepository(session)
        self.queue_repo = QueueRepository(session)
        self.events = AuthEventRepository(session)

    def list_settings(self) -> dict[str, Any]:
        """Return effective settings merged with safe defaults."""
        values = dict(SETTING_DEFAULTS)
        values["grace_minutes"] = settings.grace_minutes
        values["aging_minutes"] = settings.aging_minutes
        for record in self.repo.list_all():
            if record.key in EDITABLE_KEYS:
                values[record.key] = record.value
        return values

    def queue_thresholds(self) -> tuple[int, int]:
        """Return effective (grace_minutes, aging_minutes) for QueueService."""
        values = self.list_settings()
        return int(values["grace_minutes"]), int(values["aging_minutes"])

    def update_settings(
        self, *, actor: User, updates: dict[str, Any]
    ) -> dict[str, Any]:
        """Validate and persist known settings, appending one audit event."""
        if not updates:
            raise InvalidInput("No settings supplied")
        unknown = set(updates) - set(EDITABLE_KEYS)
        if unknown:
            raise InvalidInput(f"Unknown setting(s): {', '.join(sorted(unknown))}")
        cleaned: dict[str, Any] = {}
        for key, value in updates.items():
            cleaned[key] = self._validate(key, value)
        now = self.clock()
        for key, value in cleaned.items():
            self.repo.upsert(key, value, now, actor.id)
        self.events.add(
            event_type="SETTINGS_UPDATED",
            occurred_at=now,
            actor_user_id=actor.id,
            detail="keys=" + ",".join(sorted(cleaned)),
        )
        self.session.commit()
        return self.list_settings()

    def _validate(self, key: str, value: Any) -> Any:
        kind = EDITABLE_KEYS[key]
        if kind == "bool":
            if not isinstance(value, bool):
                raise InvalidInput(f"{key} must be true or false")
            return value
        if kind == "int":
            if isinstance(value, bool) or not isinstance(value, int):
                raise InvalidInput(f"{key} must be an integer")
            maximum = 120 if key == "grace_minutes" else 1440
            if not 0 <= value <= maximum:
                raise InvalidInput(f"{key} must be between 0 and {maximum}")
            return value
        if not isinstance(value, str):
            raise InvalidInput(f"{key} must be text")
        stripped = value.strip()
        maximum = 80 if key == "clinic_name" else 200
        if key == "clinic_name" and not stripped:
            raise InvalidInput("clinic_name cannot be empty")
        if len(stripped) > maximum:
            raise InvalidInput(f"{key} must be at most {maximum} characters")
        return stripped

    def add_doctor(
        self, *, actor: User, name: str, is_active: bool = True
    ) -> dict[str, Any]:
        """Create a doctor/room and audit the change."""
        cleaned = name.strip()
        if not 1 <= len(cleaned) <= 50:
            raise InvalidInput("Doctor name must be 1-50 characters")
        doctor = self.queue_repo.add_doctor(cleaned)
        doctor.is_active = is_active
        now = self.clock()
        self.events.add(
            event_type="DOCTOR_CREATED",
            occurred_at=now,
            actor_user_id=actor.id,
            detail=f"doctor_id={doctor.id}",
        )
        self.session.commit()
        return self._doctor_dict(doctor)

    def update_doctor(
        self, *, actor: User, doctor_id: int, name: str | None, is_active: bool | None
    ) -> dict[str, Any]:
        """Rename or toggle a doctor; block turning off a doctor with an active patient."""
        doctor = self.queue_repo.get_doctor(doctor_id)
        if doctor is None:
            raise NotFound(f"Doctor {doctor_id} not found")
        if name is not None:
            cleaned = name.strip()
            if not 1 <= len(cleaned) <= 50:
                raise InvalidInput("Doctor name must be 1-50 characters")
            doctor.name = cleaned
        if is_active is not None:
            if not is_active and self.queue_repo.doctor_active_entry(doctor_id) is not None:
                raise Conflict("Cannot deactivate a doctor with an active patient")
            doctor.is_active = is_active
        now = self.clock()
        self.events.add(
            event_type="DOCTOR_UPDATED",
            occurred_at=now,
            actor_user_id=actor.id,
            detail=f"doctor_id={doctor.id} active={doctor.is_active}",
        )
        self.session.commit()
        return self._doctor_dict(doctor)

    @staticmethod
    def _doctor_dict(doctor: Any) -> dict[str, Any]:
        return {"id": doctor.id, "name": doctor.name, "is_active": doctor.is_active}
