"""Doctor listing endpoint."""

from typing import Annotated

from fastapi import APIRouter, Depends

from app.api.dependencies import get_service
from app.schemas import DoctorOut, EntryOut
from app.services.queue_service import QueueService

router = APIRouter(prefix="/api/doctors", tags=["doctors"])


@router.get("", response_model=list[DoctorOut])
def list_doctors(
    service: Annotated[QueueService, Depends(get_service)],
) -> list[DoctorOut]:
    """List active synthetic doctors and their current queue entry."""
    result: list[DoctorOut] = []
    for doctor in service.repo.list_doctors():
        active = service.repo.doctor_active_entry(doctor.id)
        result.append(
            DoctorOut(
                id=doctor.id,
                name=doctor.name,
                is_active=doctor.is_active,
                current_entry=EntryOut.model_validate(active) if active else None,
            )
        )
    return result
