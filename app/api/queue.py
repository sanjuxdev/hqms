"""Queue listing, snapshots, and lifecycle actions."""

from typing import Annotated

from fastapi import APIRouter, Depends

from app.api.dependencies import get_service
from app.domain import pick_next
from app.repositories import QueueRepository
from app.schemas import CallNext, EntryOut, SnapshotOut
from app.services.queue_service import QueueService

router = APIRouter(prefix="/api/queue", tags=["queue"])


@router.get("", response_model=list[EntryOut])
def list_queue(service: Annotated[QueueService, Depends(get_service)]) -> list[EntryOut]:
    """Return waiting entries ordered by triage and FIFO arrival."""
    waiting = service.repo.list_waiting()
    ordered: list[EntryOut] = []
    remaining = list(waiting)
    while (entry := pick_next(remaining)) is not None:
        ordered.append(EntryOut.model_validate(entry))
        remaining.remove(entry)
    return ordered


@router.get("/snapshot", response_model=SnapshotOut)
def snapshot(service: Annotated[QueueService, Depends(get_service)]) -> SnapshotOut:
    """Return active service entries and the next ten waiting entries."""
    repo = QueueRepository(service.session)
    now_serving = repo.list_active_entries()
    remaining = list(repo.list_waiting())
    next_entries = []
    for _ in range(min(10, len(remaining))):
        entry = pick_next(remaining)
        if entry is not None:
            next_entries.append(entry)
            remaining.remove(entry)
    return SnapshotOut(
        now_serving=[EntryOut.model_validate(entry) for entry in now_serving],
        next=[EntryOut.model_validate(entry) for entry in next_entries],
    )


@router.post("/call-next", response_model=EntryOut)
def call_next(
    body: CallNext, service: Annotated[QueueService, Depends(get_service)]
) -> EntryOut:
    """Call the next waiting patient for a doctor."""
    return service.call_next(body.doctor_id)


@router.post("/{entry_id}/start", response_model=EntryOut)
def start_entry(
    entry_id: int, service: Annotated[QueueService, Depends(get_service)]
) -> EntryOut:
    """Start service for a called entry."""
    return service.start(entry_id)


@router.post("/{entry_id}/complete", response_model=EntryOut)
def complete_entry(
    entry_id: int, service: Annotated[QueueService, Depends(get_service)]
) -> EntryOut:
    """Complete a patient currently in service."""
    return service.complete(entry_id)


@router.post("/{entry_id}/no-show", response_model=EntryOut)
def mark_no_show(
    entry_id: int, service: Annotated[QueueService, Depends(get_service)]
) -> EntryOut:
    """Mark a called patient as a no-show."""
    return service.no_show(entry_id)


@router.post("/{entry_id}/cancel", response_model=EntryOut)
def cancel_entry(
    entry_id: int, service: Annotated[QueueService, Depends(get_service)]
) -> EntryOut:
    """Cancel a patient who remains waiting."""
    return service.cancel(entry_id)
