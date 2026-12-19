"""Runtime settings administration endpoints."""

from typing import Annotated

from fastapi import APIRouter, Depends

from app.api.dependencies import AdminUser, get_settings_service
from app.schemas import PublicSettingsOut, SettingsOut, SettingsUpdate
from app.services.settings_service import SettingsService

router = APIRouter(prefix="/api/settings", tags=["settings"])


@router.get("/public", response_model=PublicSettingsOut)
def public_settings(
    service: Annotated[SettingsService, Depends(get_settings_service)],
) -> PublicSettingsOut:
    """Return display-safe clinic name and message without any session."""
    values = service.list_settings()
    return PublicSettingsOut(
        clinic_name=values["clinic_name"],
        display_message=values["display_message"],
        display_chime=values["display_chime"],
    )


@router.get("", response_model=SettingsOut)
def get_settings(
    service: Annotated[SettingsService, Depends(get_settings_service)],
    _actor: AdminUser,
) -> SettingsOut:
    """Return effective clinic and queue-rule settings."""
    return SettingsOut(**service.list_settings())


@router.put("", response_model=SettingsOut)
def update_settings(
    body: SettingsUpdate,
    actor: AdminUser,
    service: Annotated[SettingsService, Depends(get_settings_service)],
) -> SettingsOut:
    """Validate and persist settings; every change is audited."""
    updates = {key: value for key, value in body.model_dump().items() if value is not None}
    return SettingsOut(**service.update_settings(actor=actor, updates=updates))
