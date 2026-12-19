"""Queue listing, snapshots, history, and lifecycle actions."""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query

from app.api.dependencies import (
    AdminUser,
    AnyStaff,
    DoctorOrAdmin,
    HistoryUser,
    ReceptionOrAdmin,
    get_service,
)
from app.enums import TriageLevel
from app.errors import Forbidden
from app.models import User
from app.schemas import (
    AutoSimResetOut,
    AutoSimScenarioOut,
    AutoSimStepOut,
    AutoSimStepRequest,
    CallNext,
    EntryDetailOut,
    EntryOut,
    EntryPageOut,
    EventOut,
    PriorityOverride,
    SnapshotOut,
)
from app.services.auto_sim_service import (
    get_auto_sim_scenario_def,
    list_auto_sim_scenarios,
    reset_auto_sim_entries,
    run_auto_sim_step,
)
from app.services.queue_service import QueueService

router = APIRouter(prefix="/api/queue", tags=["queue"])


def _check_doctor_scope(user: User, entry_doctor_id: int | None) -> None:
    """Doctors may only act on entries assigned to their own linked doctor id."""
    if user.role == "DOCTOR" and entry_doctor_id != user.doctor_id:
        raise Forbidden("Doctors may only act on their own patients")


@router.get("", response_model=list[EntryOut])
def list_queue(
    service: Annotated[QueueService, Depends(get_service)],
    _user: AnyStaff,
) -> list[EntryOut]:
    """Return waiting entries ordered by triage and FIFO arrival."""
    return [EntryOut.model_validate(entry) for entry in service.list_waiting()]


@router.get("/snapshot", response_model=SnapshotOut)
def snapshot(service: Annotated[QueueService, Depends(get_service)]) -> SnapshotOut:
    """Return active service entries and the next ten waiting entries (public)."""
    data = service.snapshot()
    return SnapshotOut(
        now_serving=[EntryOut.model_validate(entry) for entry in data["now_serving"]],
        next=[EntryOut.model_validate(entry) for entry in data["next"]],
    )


@router.get("/entries", response_model=EntryPageOut)
def list_entry_history(
    _user: HistoryUser,
    service: Annotated[QueueService, Depends(get_service)],
    status: Annotated[str | None, Query(max_length=12)] = None,
    triage_level: Annotated[int | None, Query(ge=1, le=3)] = None,
    doctor_id: Annotated[int | None, Query(ge=1)] = None,
    search: Annotated[str | None, Query(max_length=10)] = None,
    is_simulation: Annotated[bool | None, Query()] = None,
    start_date: Annotated[date | None, Query()] = None,
    end_date: Annotated[date | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> EntryPageOut:
    """Return paginated queue history for admin/viewer reporting."""
    rows, total = service.entry_page(
        status=status,
        triage_level=triage_level,
        doctor_id=doctor_id,
        search=search,
        is_simulation=is_simulation,
        start_date=start_date,
        end_date=end_date,
        limit=limit,
        offset=offset,
    )
    return EntryPageOut(
        items=[EntryOut.model_validate(row) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/entries/{entry_id}", response_model=EntryDetailOut)
def entry_detail(
    entry_id: int,
    _user: HistoryUser,
    service: Annotated[QueueService, Depends(get_service)],
) -> EntryDetailOut:
    """Return one queue entry with its append-only event timeline."""
    entry = service.get_entry(entry_id)
    base = EntryOut.model_validate(entry).model_dump()
    events = [
        EventOut(
            id=event.id,
            entry_id=event.entry_id,
            event_type=event.event_type,
            from_status=event.from_status,
            to_status=event.to_status,
            doctor_id=event.doctor_id,
            detail=getattr(event, "detail", None),
            occurred_at=event.occurred_at,
        )
        for event in service.entry_events(entry_id)
    ]
    return EntryDetailOut(**base, events=events)


@router.post("/call-next", response_model=EntryOut)
def call_next(
    body: CallNext,
    user: DoctorOrAdmin,
    service: Annotated[QueueService, Depends(get_service)],
) -> EntryOut:
    """Call the next waiting patient; doctors are scoped to their linked room."""
    doctor_id = body.doctor_id
    if user.role == "DOCTOR":
        if user.doctor_id is None:
            raise Forbidden("This doctor account is not linked to a room")
        if body.doctor_id != user.doctor_id:
            raise Forbidden("Doctors may only call patients for their own room")
        doctor_id = user.doctor_id
    return service.call_next(doctor_id)


@router.post("/{entry_id}/start", response_model=EntryOut)
def start_entry(
    entry_id: int,
    user: DoctorOrAdmin,
    service: Annotated[QueueService, Depends(get_service)],
) -> EntryOut:
    """Start service for a called entry."""
    entry = service.get_entry(entry_id)
    _check_doctor_scope(user, entry.doctor_id)
    return service.start(entry_id)


@router.post("/{entry_id}/complete", response_model=EntryOut)
def complete_entry(
    entry_id: int,
    user: DoctorOrAdmin,
    service: Annotated[QueueService, Depends(get_service)],
) -> EntryOut:
    """Complete a patient currently in service."""
    entry = service.get_entry(entry_id)
    _check_doctor_scope(user, entry.doctor_id)
    return service.complete(entry_id)


@router.post("/{entry_id}/no-show", response_model=EntryOut)
def mark_no_show(
    entry_id: int,
    user: DoctorOrAdmin,
    service: Annotated[QueueService, Depends(get_service)],
) -> EntryOut:
    """Mark a called patient as a no-show."""
    entry = service.get_entry(entry_id)
    _check_doctor_scope(user, entry.doctor_id)
    return service.no_show(entry_id)


@router.patch("/{entry_id}/priority", response_model=EntryOut)
def override_priority(
    entry_id: int,
    body: PriorityOverride,
    _user: AdminUser,
    service: Annotated[QueueService, Depends(get_service)],
) -> EntryOut:
    """Admin-only triage override for a waiting ticket, recorded as an event."""
    return EntryOut.model_validate(
        service.override_priority(entry_id, TriageLevel(body.triage_level))
    )


@router.post("/{entry_id}/cancel", response_model=EntryOut)
def cancel_entry(
    entry_id: int,
    _user: ReceptionOrAdmin,
    service: Annotated[QueueService, Depends(get_service)],
) -> EntryOut:
    """Cancel a patient who remains waiting."""
    return service.cancel(entry_id)


@router.get("/auto-sim/scenario", response_model=AutoSimScenarioOut)
def get_auto_sim_scenario(
    _user: ReceptionOrAdmin,
    scenario: str | None = Query(default=None),
) -> AutoSimScenarioOut:
    """Return the deterministic synthetic patient scenario for automated simulation."""
    try:
        scenario_def = get_auto_sim_scenario_def(scenario)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return AutoSimScenarioOut(
        scenario=scenario_def.id,
        title=scenario_def.title,
        description=scenario_def.description,
        total_patients=len(scenario_def.patients),
        patients=[
            {
                "patient_id": item.synthetic_id,
                "condition": item.condition,
                "priority": item.priority_label,
                "triage_level": int(item.triage_level),
                "gender": item.gender.value,
                "age": item.age,
                "symptom": item.symptom,
                "room_preference": item.room_preference,
            }
            for item in scenario_def.patients
        ],
        scenarios=list_auto_sim_scenarios(),
    )


@router.post("/auto-sim/step", response_model=AutoSimStepOut)
def step_auto_sim(
    body: AutoSimStepRequest,
    _user: ReceptionOrAdmin,
    service: Annotated[QueueService, Depends(get_service)],
) -> AutoSimStepOut:
    """Execute one automated patient arrival, assessment, and room allocation step."""
    try:
        result = run_auto_sim_step(
            service.session,
            service,
            body.session_id,
            body.step_index,
            scenario=body.scenario,
            floor=body.floor,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        import logging

        service.session.rollback()
        logging.getLogger(__name__).exception("Auto simulation step failed (floor=%s, step=%s)", body.floor, body.step_index)
        raise HTTPException(status_code=500, detail=f"Auto simulation step failed: {type(exc).__name__}: {exc}") from exc
    return AutoSimStepOut(
        **{
            **result,
            "entry": EntryOut.model_validate(result["entry"]),
        }
    )


@router.post("/auto-sim/reset", response_model=AutoSimResetOut)
def reset_auto_sim(
    _user: ReceptionOrAdmin,
    service: Annotated[QueueService, Depends(get_service)],
) -> AutoSimResetOut:
    """Clear active/waiting simulation-generated records without touching real patients."""
    cleared = reset_auto_sim_entries(service.session, service)
    return AutoSimResetOut(cleared=cleared)
