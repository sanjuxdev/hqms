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
    return [
        DoctorOut(
            id=doctor.id,
            name=doctor.name,
            is_active=doctor.is_active,
            current_entry=EntryOut.model_validate(active) if active else None,
        )
        for doctor, active in service.doctors_with_active_entries()
    ]
