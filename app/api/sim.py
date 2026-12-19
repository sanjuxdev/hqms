"""Development-only simulation API endpoints under /api/sim."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.dependencies import get_simulation_manager, require_roles
from app.config import settings
from app.database import get_db
from app.enums import ScenarioName
from app.schemas import (
    SimActionOut,
    SimActionRequest,
    SimModeUpdate,
    SimSessionCreate,
    SimSessionOut,
    SimStepRequest,
    SimulationRunOut,
)
from app.services.simulation_service import SimulationManager


def require_dev() -> None:
    """Reject simulation API requests unless HQMS_DEV=1 is enabled."""
    if not settings.dev_enabled:
        raise HTTPException(status_code=404, detail="Development endpoints are disabled")


router = APIRouter(
    prefix="/api/sim",
    tags=["simulation"],
    dependencies=[Depends(require_dev), Depends(require_roles("ADMIN"))],
)


@router.post("/sessions", status_code=status.HTTP_201_CREATED, response_model=SimSessionOut)
def create_session(
    body: SimSessionCreate,
    manager: Annotated[SimulationManager, Depends(get_simulation_manager)],
) -> dict[str, Any]:
    """Create a new isolated in-memory simulation session."""
    return manager.create_session(scenario=body.scenario, seed=body.seed, mode=body.mode)


@router.get("/sessions/{session_id}", response_model=SimSessionOut)
def get_session(
    session_id: str,
    manager: Annotated[SimulationManager, Depends(get_simulation_manager)],
) -> dict[str, Any]:
    """Return the current snapshot, virtual clock, metrics, and events for a session."""
    return manager.get_session(session_id)


@router.post("/sessions/{session_id}/mode", response_model=SimSessionOut)
def set_mode(
    session_id: str,
    body: SimModeUpdate,
    manager: Annotated[SimulationManager, Depends(get_simulation_manager)],
) -> dict[str, Any]:
    """Switch a live simulation session between autoplay, manual, and mixed modes."""
    return manager.set_mode(session_id, body.mode)


@router.post("/sessions/{session_id}/step", response_model=SimSessionOut)
def step_session(
    session_id: str,
    body: SimStepRequest,
    manager: Annotated[SimulationManager, Depends(get_simulation_manager)],
) -> dict[str, Any]:
    """Advance the session's virtual clock by the requested number of simulated minutes."""
    return manager.step_session(session_id, body.minutes)


@router.post("/sessions/{session_id}/actions", response_model=SimActionOut)
def apply_action(
    session_id: str,
    body: SimActionRequest,
    manager: Annotated[SimulationManager, Depends(get_simulation_manager)],
) -> dict[str, Any]:
    """Inject a manual action into a live simulation session."""
    return manager.apply_action(
        session_id,
        body.action,
        triage_level=body.triage_level,
        doctor_id=body.doctor_id,
        entry_id=body.entry_id,
        name=body.name,
    )


@router.post("/sessions/{session_id}/reset", response_model=SimSessionOut)
def reset_session(
    session_id: str,
    manager: Annotated[SimulationManager, Depends(get_simulation_manager)],
) -> dict[str, Any]:
    """Reset a simulation session back to its deterministic initial state."""
    return manager.reset_session(session_id)


@router.post(
    "/sessions/{session_id}/save",
    status_code=status.HTTP_201_CREATED,
    response_model=SimulationRunOut,
)
def save_run(
    session_id: str,
    db: Annotated[Session, Depends(get_db)],
    manager: Annotated[SimulationManager, Depends(get_simulation_manager)],
) -> dict[str, Any]:
    """Persist only aggregate scenario metrics and virtual time to simulation_runs."""
    return manager.save_run(session_id, db)


@router.get("/runs", response_model=list[SimulationRunOut])
def list_runs(
    db: Annotated[Session, Depends(get_db)],
    manager: Annotated[SimulationManager, Depends(get_simulation_manager)],
    scenario: Annotated[ScenarioName | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> list[dict[str, Any]]:
    """List saved simulation run summaries ordered newest first."""
    return manager.list_runs(db, scenario=scenario, limit=limit)
