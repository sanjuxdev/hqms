"""Doctor listing and administration endpoints."""

from typing import Annotated

from fastapi import APIRouter, Depends

from app.api.dependencies import (
    AdminUser,
    AnyStaff,
    get_service,
    get_settings_service,
)
from app.schemas import (
    DoctorAdminOut,
    DoctorCreate,
    DoctorDirectoryOut,
    DoctorOut,
    DoctorUpdate,
    EntryOut,
)
from app.services.doctor_directory import PROFESSIONAL_DOCTORS, resolve_doctor_profile
from app.services.queue_service import QueueService
from app.services.settings_service import SettingsService

router = APIRouter(prefix="/api/doctors", tags=["doctors"])


@router.get("/directory", response_model=list[DoctorDirectoryOut])
def public_directory(
    service: Annotated[QueueService, Depends(get_service)],
) -> list[DoctorDirectoryOut]:
    """Public specialist directory with names, designations, and portrait avatars."""
    db_doctors = service.doctors_with_active_entries()
    if not db_doctors:
        return [
            DoctorDirectoryOut(
                id=p.slot,
                name=p.display_name,
                display_name=p.display_name,
                designation=p.designation,
                department=p.department,
                avatar_url=p.avatar_url,
                experience_years=p.experience_years,
                bio=p.bio,
                is_active=True,
                is_busy=False,
            )
            for p in PROFESSIONAL_DOCTORS
        ]

    items: list[DoctorDirectoryOut] = []
    for doctor, active in db_doctors:
        profile = resolve_doctor_profile(doctor.id, doctor.name)
        items.append(
            DoctorDirectoryOut(
                id=doctor.id,
                name=doctor.name,
                display_name=profile["display_name"],
                designation=profile["designation"],
                department=profile["department"],
                avatar_url=profile["avatar_url"],
                experience_years=profile["experience_years"],
                bio=profile["bio"],
                is_active=doctor.is_active,
                is_busy=active is not None,
            )
        )
    return items


@router.get("", response_model=list[DoctorOut])
def list_doctors(
    service: Annotated[QueueService, Depends(get_service)],
    _user: AnyStaff,
) -> list[DoctorOut]:
    """List active doctors, specialist profiles, and their current queue entry."""
    results: list[DoctorOut] = []
    for doctor, active in service.doctors_with_active_entries():
        profile = resolve_doctor_profile(doctor.id, doctor.name)
        results.append(
            DoctorOut(
                id=doctor.id,
                name=doctor.name,
                is_active=doctor.is_active,
                current_entry=EntryOut.model_validate(active) if active else None,
                display_name=profile["display_name"],
                designation=profile["designation"],
                department=profile["department"],
                avatar_url=profile["avatar_url"],
                experience_years=profile["experience_years"],
                bio=profile["bio"],
            )
        )
    return results


@router.post("", response_model=DoctorAdminOut, status_code=201)
def create_doctor(
    body: DoctorCreate,
    actor: AdminUser,
    settings: Annotated[SettingsService, Depends(get_settings_service)],
) -> DoctorAdminOut:
    """Create a doctor/room (admin only, audited)."""
    doctor = settings.add_doctor(actor=actor, name=body.name, is_active=body.is_active)
    return DoctorAdminOut(**doctor)


@router.post("/sync-suites", status_code=200)
def sync_hospital_suites(
    actor: AdminUser,
    service: Annotated[QueueService, Depends(get_service)],
) -> dict[str, int]:
    """Idempotently add any missing hospital rooms/doctors across all 5 floors (admin only)."""
    from app.models import Doctor
    from app.services.doctor_directory import ensure_hospital_doctors

    _ = actor
    added = ensure_hospital_doctors(service.session, force=True)
    total = service.session.query(Doctor).count()
    return {"added": added, "total": total}


@router.patch("/{doctor_id}", response_model=DoctorAdminOut)
def update_doctor(
    doctor_id: int,
    body: DoctorUpdate,
    actor: AdminUser,
    settings: Annotated[SettingsService, Depends(get_settings_service)],
) -> DoctorAdminOut:
    """Rename or toggle a doctor/room, blocking off-duty while holding a patient."""
    return DoctorAdminOut(
        **settings.update_doctor(
            actor=actor,
            doctor_id=doctor_id,
            name=body.name,
            is_active=body.is_active,
        )
    )
