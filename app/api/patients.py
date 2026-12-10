"""Patient registration endpoints."""

from typing import Annotated

from fastapi import APIRouter, Depends, status

from app.api.dependencies import get_service
from app.schemas import EntryOut, PatientCreate
from app.services.queue_service import QueueService

router = APIRouter(prefix="/api/patients", tags=["patients"])


@router.post("", response_model=EntryOut, status_code=status.HTTP_201_CREATED)
def register_patient(
    body: PatientCreate, service: Annotated[QueueService, Depends(get_service)]
) -> EntryOut:
    """Register an anonymous patient in the priority queue."""
    return service.register(body.triage_level)
