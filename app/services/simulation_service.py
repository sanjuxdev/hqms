"""Isolated virtual-clock simulation engine and session lifecycle manager."""

import math
import random
import threading
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, TypeVar

import pandas as pd
from sqlalchemy import Engine, create_engine, event
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.config import settings
from app.database import Base
from app.enums import ScenarioName, SimActionType, SimulationMode, Status, TriageLevel
from app.errors import NotFound, QueueEmpty, SessionLimitReached
from app.models import Doctor, QueueEntry, SimulationRun
from app.repositories import QueueRepository
from app.services.analytics_service import load_entries_df
from app.services.analytics_service import summary as analytics_summary
from app.services.queue_service import QueueService, utcnow
from app.services.simulation_scenarios import get_scenario
from app.synthetic import DEFAULT_SERVICE_MIN_RANGE

DEFAULT_SIM_START = datetime(2026, 1, 12, 8, 0, 0)
MIN_SQL_INT = -2_147_483_648
MAX_SQL_INT = 2_147_483_647
_T = TypeVar("_T")


class VirtualClock:
    """Deterministic naive-UTC clock controlled exclusively by simulation steps."""

    def __init__(self, start: datetime = DEFAULT_SIM_START) -> None:
        self.now = start

    def __call__(self) -> datetime:
        return self.now

    def advance(self, minutes: int = 1) -> datetime:
        """Advance the virtual clock forward by `minutes`."""
        self.now += timedelta(minutes=minutes)
        return self.now


@dataclass
class DoctorPlan:
    """Scheduled autoplay lifecycle milestones for a doctor's active patient."""

    start_at_minute: int | None
    complete_at_minute: int | None
    will_no_show: bool = False


@dataclass
class SimSession:
    """Self-contained simulation session with isolated SQLite DB and lock."""

    session_id: str
    scenario: ScenarioName
    seed: int
    mode: SimulationMode
    start_time: datetime
    clock: VirtualClock
    elapsed_minutes: int
    rng: random.Random
    engine: Engine
    session_factory: sessionmaker[Session]
    doctor_plans: dict[int, DoctorPlan] = field(default_factory=dict)
    lock: threading.RLock = field(default_factory=threading.RLock)
    last_accessed_at: float = 0.0
    closed: bool = False


def _create_sim_engine_and_factory() -> tuple[Engine, sessionmaker[Session]]:
    """Create an isolated in-memory SQLite engine with foreign keys enabled."""
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    @event.listens_for(engine, "connect")
    def _enable_foreign_keys(dbapi_conn: object, _record: object) -> None:
        cursor = dbapi_conn.cursor()  # type: ignore[attr-defined]
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    return engine, factory


def _serialize_entry(entry: QueueEntry) -> dict[str, Any]:
    return {
        "id": entry.id,
        "ticket_code": entry.ticket_code,
        "triage_level": entry.triage_level,
        "status": entry.status,
        "doctor_id": entry.doctor_id,
        "patient_gender": entry.patient_gender,
        "arrived_at": entry.arrived_at,
        "called_at": entry.called_at,
        "started_at": entry.started_at,
        "completed_at": entry.completed_at,
    }


def _serialize_doctor(doctor: Doctor, active_entry: QueueEntry | None) -> dict[str, Any]:
    return {
        "id": doctor.id,
        "name": doctor.name,
        "is_active": doctor.is_active,
        "current_entry": _serialize_entry(active_entry) if active_entry is not None else None,
    }


def _compute_metrics(db: Session, sim_session: SimSession) -> dict[str, Any]:
    """Compute analytics summary for the session's virtual date span."""
    df = load_entries_df(
        db,
        start_date=sim_session.start_time.date(),
        end_date=sim_session.clock().date(),
    )
    for column in ("arrived_at", "called_at", "started_at", "completed_at"):
        if column in df:
            df[column] = pd.to_datetime(df[column])
    return analytics_summary(df)


def _serialize_run(run: SimulationRun) -> dict[str, Any]:
    return {
        "id": run.id,
        "scenario": run.scenario,
        "seed": run.seed,
        "simulated_minutes": run.simulated_minutes,
        "final_virtual_time": run.final_virtual_time,
        "metrics": run.metrics,
        "created_at": run.created_at,
    }


class SimulationManager:
    """Manage concurrent, isolated, lock-protected simulation sessions."""

    def __init__(
        self,
        max_sessions: int | None = None,
        idle_ttl_seconds: float | None = None,
        monotonic_clock: Callable[[], float] = time.monotonic,
        utc_clock: Callable[[], datetime] = utcnow,
    ) -> None:
        if max_sessions is not None and max_sessions < 1:
            raise ValueError("max_sessions must be at least 1")
        if idle_ttl_seconds is not None and (
            not math.isfinite(idle_ttl_seconds) or idle_ttl_seconds <= 0
        ):
            raise ValueError("idle_ttl_seconds must be positive")
        self._max_sessions = max_sessions
        self._idle_ttl_seconds = idle_ttl_seconds
        self._monotonic_clock = monotonic_clock
        self._utc_clock = utc_clock
        self._registry_lock = threading.Lock()
        self._sessions: dict[str, SimSession] = {}

    def _effective_max_sessions(self) -> int:
        return settings.sim_max_sessions if self._max_sessions is None else self._max_sessions

    def _effective_idle_ttl(self) -> float:
        return (
            settings.sim_idle_ttl_seconds
            if self._idle_ttl_seconds is None
            else self._idle_ttl_seconds
        )

    def _pop_expired_locked(self) -> list[SimSession]:
        """Remove and return idle sessions; caller must hold `_registry_lock`."""
        now = self._monotonic_clock()
        ttl = self._effective_idle_ttl()
        expired_ids = [
            sid for sid, session in self._sessions.items() if now - session.last_accessed_at >= ttl
        ]
        return [self._sessions.pop(sid) for sid in expired_ids]

    @staticmethod
    def _dispose_sessions(sessions: list[SimSession]) -> None:
        """Close and dispose removed sessions outside `_registry_lock`."""
        for sim_session in sessions:
            with sim_session.lock:
                if not sim_session.closed:
                    sim_session.closed = True
                    sim_session.engine.dispose()

    def _initialize_starting_doctors(self, sim_session: SimSession) -> None:
        scenario_def = get_scenario(sim_session.scenario)
        with sim_session.session_factory() as db:
            service = QueueService(db, clock=sim_session.clock)
            for idx in range(1, scenario_def.initial_doctors + 1):
                service.add_doctor(f"Doctor {idx}")

    def _build_session(
        self,
        scenario: ScenarioName,
        seed: int,
        mode: SimulationMode,
    ) -> SimSession:
        engine, session_factory = _create_sim_engine_and_factory()
        sim_session = SimSession(
            session_id=str(uuid.uuid4()),
            scenario=scenario,
            seed=seed,
            mode=mode,
            start_time=DEFAULT_SIM_START,
            clock=VirtualClock(DEFAULT_SIM_START),
            elapsed_minutes=0,
            rng=random.Random(seed),
            engine=engine,
            session_factory=session_factory,
            last_accessed_at=self._monotonic_clock(),
        )
        self._initialize_starting_doctors(sim_session)
        return sim_session

    def _use_session(self, session_id: str, fn: Callable[[SimSession], _T]) -> _T:
        """Purge idle sessions, resolve target session, and run `fn` under `s.lock`."""
        with self._registry_lock:
            removed = self._pop_expired_locked()
            sim_session = self._sessions.get(session_id)
            if sim_session is not None:
                sim_session.last_accessed_at = self._monotonic_clock()
        self._dispose_sessions(removed)
        if sim_session is None:
            raise NotFound(f"Simulation session {session_id} not found")
        with sim_session.lock:
            if sim_session.closed:
                raise NotFound(f"Simulation session {session_id} not found")
            try:
                return fn(sim_session)
            finally:
                if not sim_session.closed:
                    sim_session.last_accessed_at = self._monotonic_clock()

    def _build_state_dict(self, sim_session: SimSession) -> dict[str, Any]:
        with sim_session.session_factory() as db:
            service = QueueService(db, clock=sim_session.clock)
            doctors = [
                _serialize_doctor(doctor, active)
                for doctor, active in service.doctors_with_active_entries()
            ]
            waiting = [_serialize_entry(entry) for entry in service.list_waiting()]
            active_entries = [
                _serialize_entry(entry) for entry in service.snapshot()["now_serving"]
            ]
            metrics = _compute_metrics(db, sim_session)
            events = service.recent_events(limit=100)
        return {
            "session_id": sim_session.session_id,
            "scenario": sim_session.scenario.value,
            "seed": sim_session.seed,
            "mode": sim_session.mode.value,
            "virtual_time": sim_session.clock(),
            "elapsed_minutes": sim_session.elapsed_minutes,
            "doctors": doctors,
            "waiting": waiting,
            "active_entries": active_entries,
            "metrics": metrics,
            "events": events,
        }

    def _tick_one_minute(self, sim_session: SimSession) -> None:
        sim_session.clock.advance(minutes=1)
        sim_session.elapsed_minutes += 1
        minute = sim_session.elapsed_minutes

        with sim_session.session_factory() as db:
            service = QueueService(db, clock=sim_session.clock)
            if sim_session.mode == SimulationMode.MANUAL:
                service.expire_called()
                return

            scenario_def = get_scenario(sim_session.scenario)

            # Phase A: Scheduled staffing changes & arrivals
            staffing_changes = scenario_def.staffing_events_at(minute)
            if staffing_changes:
                doctors = service.repo.list_doctors()
                for change in staffing_changes:
                    idx = change.doctor_index - 1
                    if 0 <= idx < len(doctors):
                        service.set_doctor_active(doctors[idx].id, change.is_active)

            for triage in scenario_def.arrivals_at(minute, sim_session.rng):
                service.register(triage)

            # Phase B: Expire overdue calls and advance in-flight doctor work
            service.expire_called()
            for doctor, active in service.doctors_with_active_entries():
                if active is None:
                    sim_session.doctor_plans.pop(doctor.id, None)
                    continue
                if active.status == Status.CALLED.value:
                    plan = sim_session.doctor_plans.get(doctor.id)
                    if plan is None:
                        duration = sim_session.rng.randint(*DEFAULT_SERVICE_MIN_RANGE)
                        plan = DoctorPlan(
                            start_at_minute=minute,
                            complete_at_minute=minute + duration,
                            will_no_show=False,
                        )
                        sim_session.doctor_plans[doctor.id] = plan
                    if (
                        not plan.will_no_show
                        and plan.start_at_minute is not None
                        and minute >= plan.start_at_minute
                    ):
                        service.start(active.id)
                elif active.status == Status.IN_SERVICE.value:
                    plan = sim_session.doctor_plans.get(doctor.id)
                    if plan is None:
                        duration = sim_session.rng.randint(*DEFAULT_SERVICE_MIN_RANGE)
                        plan = DoctorPlan(
                            start_at_minute=None,
                            complete_at_minute=minute + duration,
                            will_no_show=False,
                        )
                        sim_session.doctor_plans[doctor.id] = plan
                    if plan.complete_at_minute is not None and minute >= plan.complete_at_minute:
                        service.complete(active.id)
                        sim_session.doctor_plans.pop(doctor.id, None)

            # Phase C: Assign idle active doctors
            for doctor, active in service.doctors_with_active_entries():
                if not doctor.is_active or active is not None:
                    continue
                try:
                    service.call_next(doctor.id)
                except QueueEmpty:
                    break
                will_no_show = sim_session.rng.random() < scenario_def.no_show_prob(minute)
                if will_no_show:
                    sim_session.doctor_plans[doctor.id] = DoctorPlan(
                        start_at_minute=None,
                        complete_at_minute=None,
                        will_no_show=True,
                    )
                else:
                    service_min = scenario_def.sample_service_minutes(sim_session.rng, minute)
                    sim_session.doctor_plans[doctor.id] = DoctorPlan(
                        start_at_minute=minute + 1,
                        complete_at_minute=minute + 1 + service_min,
                        will_no_show=False,
                    )

    def create_session(
        self,
        scenario: ScenarioName,
        seed: int = 42,
        mode: SimulationMode = SimulationMode.AUTOPLAY,
    ) -> dict[str, Any]:
        """Create a new isolated simulation session."""
        if (
            isinstance(seed, bool)
            or not isinstance(seed, int)
            or not (MIN_SQL_INT <= seed <= MAX_SQL_INT)
        ):
            raise ValueError(f"seed must be an integer between {MIN_SQL_INT} and {MAX_SQL_INT}")
        scenario_enum = ScenarioName(scenario)
        mode_enum = SimulationMode(mode)
        sim_session: SimSession | None = None
        limit_reached = False
        with self._registry_lock:
            removed = self._pop_expired_locked()
            if len(self._sessions) >= self._effective_max_sessions():
                limit_reached = True
            else:
                sim_session = self._build_session(scenario_enum, seed, mode_enum)
                sim_session.last_accessed_at = self._monotonic_clock()
                self._sessions[sim_session.session_id] = sim_session
        self._dispose_sessions(removed)
        if limit_reached or sim_session is None:
            raise SessionLimitReached("Maximum live simulation sessions reached")
        with sim_session.lock:
            try:
                return self._build_state_dict(sim_session)
            finally:
                if not sim_session.closed:
                    sim_session.last_accessed_at = self._monotonic_clock()

    def get_session(self, session_id: str) -> dict[str, Any]:
        """Return the current state snapshot of a live simulation session."""
        return self._use_session(session_id, self._build_state_dict)

    def set_mode(self, session_id: str, mode: SimulationMode) -> dict[str, Any]:
        """Switch a session's execution mode without altering its queue state."""
        mode_enum = SimulationMode(mode)

        def _update(sim_session: SimSession) -> dict[str, Any]:
            sim_session.mode = mode_enum
            return self._build_state_dict(sim_session)

        return self._use_session(session_id, _update)

    def step_session(self, session_id: str, minutes: int) -> dict[str, Any]:
        """Advance the session clock by `minutes` 1-minute deterministic ticks."""
        if isinstance(minutes, bool) or not isinstance(minutes, int) or not (1 <= minutes <= 720):
            raise ValueError("minutes must be an integer between 1 and 720")

        def _step(sim_session: SimSession) -> dict[str, Any]:
            for _ in range(minutes):
                self._tick_one_minute(sim_session)
            return self._build_state_dict(sim_session)

        return self._use_session(session_id, _step)

    def apply_action(
        self,
        session_id: str,
        action: SimActionType,
        *,
        triage_level: TriageLevel | None = None,
        doctor_id: int | None = None,
        entry_id: int | None = None,
        name: str | None = None,
    ) -> dict[str, Any]:
        """Inject a manual queue/staffing action in any mode without altering `session.mode`."""
        action_enum = SimActionType(action)

        def _apply(sim_session: SimSession) -> dict[str, Any]:
            entry_out: dict[str, Any] | None = None
            doctor_out: dict[str, Any] | None = None

            with sim_session.session_factory() as db:
                service = QueueService(db, clock=sim_session.clock)
                if action_enum == SimActionType.ADD_PATIENT:
                    if triage_level is None:
                        raise ValueError("triage_level is required for add_patient")
                    entry = service.register(TriageLevel(triage_level))
                    entry_out = _serialize_entry(entry)
                elif action_enum == SimActionType.ADD_DOCTOR:
                    existing = service.repo.list_doctors()
                    stripped = name.strip() if name is not None else ""
                    doctor_name = stripped or f"Doctor {len(existing) + 1}"
                    doctor = service.add_doctor(doctor_name)
                    doctor_out = _serialize_doctor(doctor, None)
                elif action_enum == SimActionType.REMOVE_DOCTOR:
                    if doctor_id is None:
                        raise ValueError("doctor_id is required for remove_doctor")
                    doctor = service.set_doctor_active(doctor_id, False)
                    active = service.repo.doctor_active_entry(doctor.id)
                    doctor_out = _serialize_doctor(doctor, active)
                elif action_enum == SimActionType.CALL_NEXT:
                    if doctor_id is None:
                        raise ValueError("doctor_id is required for call_next")
                    entry = service.call_next(doctor_id)
                    sim_session.doctor_plans.pop(doctor_id, None)
                    doctor = service.repo.get_doctor(doctor_id)
                    entry_out = _serialize_entry(entry)
                    doctor_out = _serialize_doctor(doctor, entry) if doctor is not None else None
                elif action_enum == SimActionType.START:
                    if entry_id is None:
                        raise ValueError("entry_id is required for start")
                    entry = service.start(entry_id)
                    if entry.doctor_id is not None:
                        existing_plan = sim_session.doctor_plans.get(entry.doctor_id)
                        if (
                            existing_plan is not None
                            and not existing_plan.will_no_show
                            and existing_plan.complete_at_minute is not None
                        ):
                            sim_session.doctor_plans[entry.doctor_id] = DoctorPlan(
                                start_at_minute=None,
                                complete_at_minute=existing_plan.complete_at_minute,
                                will_no_show=False,
                            )
                        else:
                            duration = sim_session.rng.randint(*DEFAULT_SERVICE_MIN_RANGE)
                            sim_session.doctor_plans[entry.doctor_id] = DoctorPlan(
                                start_at_minute=None,
                                complete_at_minute=sim_session.elapsed_minutes + duration,
                                will_no_show=False,
                            )
                    entry_out = _serialize_entry(entry)
                elif action_enum == SimActionType.COMPLETE:
                    if entry_id is None:
                        raise ValueError("entry_id is required for complete")
                    entry = service.complete(entry_id)
                    if entry.doctor_id is not None:
                        sim_session.doctor_plans.pop(entry.doctor_id, None)
                    entry_out = _serialize_entry(entry)
                elif action_enum == SimActionType.NO_SHOW:
                    if entry_id is None:
                        raise ValueError("entry_id is required for no_show")
                    entry = service.no_show(entry_id)
                    if entry.doctor_id is not None:
                        sim_session.doctor_plans.pop(entry.doctor_id, None)
                    entry_out = _serialize_entry(entry)

            return {
                "action": action_enum.value,
                "entry": entry_out,
                "doctor": doctor_out,
                "state": self._build_state_dict(sim_session),
            }

        return self._use_session(session_id, _apply)

    def reset_session(self, session_id: str) -> dict[str, Any]:
        """Reset a simulation session back to tick 0 while preserving its mode."""

        def _reset(sim_session: SimSession) -> dict[str, Any]:
            sim_session.engine.dispose()
            engine, session_factory = _create_sim_engine_and_factory()
            sim_session.engine = engine
            sim_session.session_factory = session_factory
            sim_session.clock = VirtualClock(sim_session.start_time)
            sim_session.elapsed_minutes = 0
            sim_session.rng = random.Random(sim_session.seed)
            sim_session.doctor_plans.clear()
            self._initialize_starting_doctors(sim_session)
            return self._build_state_dict(sim_session)

        return self._use_session(session_id, _reset)

    def save_run(self, session_id: str, main_db: Session) -> dict[str, Any]:
        """Snapshot session metrics under `s.lock` and persist summary to `main_db`."""

        def _snapshot(
            sim_session: SimSession,
        ) -> tuple[str, int, int, datetime, dict[str, Any]]:
            with sim_session.session_factory() as db:
                metrics = _compute_metrics(db, sim_session)
            return (
                sim_session.scenario.value,
                sim_session.seed,
                sim_session.elapsed_minutes,
                sim_session.clock(),
                metrics,
            )

        scenario, seed, simulated_minutes, final_virtual_time, metrics = self._use_session(
            session_id, _snapshot
        )
        run = QueueRepository(main_db).add_simulation_run(
            scenario=scenario,
            seed=seed,
            simulated_minutes=simulated_minutes,
            final_virtual_time=final_virtual_time,
            metrics=metrics,
            created_at=self._utc_clock(),
        )
        main_db.commit()
        main_db.refresh(run)
        return _serialize_run(run)

    def list_runs(
        self,
        main_db: Session,
        *,
        scenario: ScenarioName | None = None,
        limit: int = 50,
    ) -> list[dict[str, Any]]:
        """List saved aggregate simulation runs ordered newest first."""
        scenario_str = scenario.value if isinstance(scenario, ScenarioName) else scenario
        runs = QueueRepository(main_db).list_simulation_runs(scenario=scenario_str, limit=limit)
        return [_serialize_run(run) for run in runs]

    def close_all(self) -> None:
        """Dispose all active sessions and clear the registry."""
        with self._registry_lock:
            removed = list(self._sessions.values())
            self._sessions.clear()
        self._dispose_sessions(removed)


_manager: SimulationManager | None = None
_manager_lock = threading.Lock()


def get_simulation_manager() -> SimulationManager:
    """Return the process-wide SimulationManager singleton."""
    global _manager
    if _manager is None:
        with _manager_lock:
            if _manager is None:
                _manager = SimulationManager()
    return _manager
