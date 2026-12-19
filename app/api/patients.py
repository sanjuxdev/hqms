"""Patient registration endpoints."""

from typing import Annotated

from fastapi import APIRouter, Depends, status

from app.api.dependencies import get_service, require_patient_registration
from app.schemas import EntryOut, PatientCreate
from app.services.queue_service import QueueService

router = APIRouter(prefix="/api/patients", tags=["patients"])


@router.post(
    "",
    response_model=EntryOut,
    response_model_exclude={"source", "is_simulation"},
    status_code=status.HTTP_201_CREATED,
)
def register_patient(
    body: PatientCreate,
    service: Annotated[QueueService, Depends(get_service)],
    _actor: Annotated[object, Depends(require_patient_registration)],
) -> EntryOut:
    """Register an anonymous patient in the priority queue."""
    return service.register(body.triage_level, body.gender, auto_route=body.auto_route)
