"""Development-only synthetic traffic endpoint."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status

from app.api.dependencies import AdminUser, get_service
from app.config import settings
from app.schemas import SyntheticCreate
from app.services.queue_service import QueueService
from app.synthetic import generate

router = APIRouter(prefix="/api/dev", tags=["development"])


@router.post("/synthetic", status_code=status.HTTP_201_CREATED)
def generate_synthetic(
    body: SyntheticCreate,
    service: Annotated[QueueService, Depends(get_service)],
    _actor: AdminUser,
) -> dict[str, int]:
    """Generate seeded demo entries only when HQMS_DEV=1 is configured."""
    if not settings.dev_enabled:
        raise HTTPException(status_code=404, detail="Development endpoints are disabled")
    entries = generate(service.session, service.clock, body.count, body.seed)
    return {"created": len(entries), "seed": body.seed}
