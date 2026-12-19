"""Integration tests for SimulationManager, virtual clock, scenarios, locking, and isolation."""

import threading
import time
from datetime import timedelta
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.domain import effective_level
from app.enums import (
    EventType,
    ScenarioName,
    SimActionType,
    SimulationMode,
    Status,
    TriageLevel,
)
from app.errors import DoctorBusy, InvalidTransition, NotFound, QueueEmpty, SessionLimitReached
from app.models import Doctor, Patient, QueueEntry, QueueEvent, SimulationRun, TicketCounter
from app.services.simulation_service import (
    DEFAULT_SIM_START,
    SimulationManager,
    get_simulation_manager,
)


def _strip_session_id(state: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in state.items() if k != "session_id"}


def test_determinism_identical_seed_and_step_splitting() -> None:
    """Same (scenario, seed, actions) and step(10) == step(5) + step(5) yield identical state."""
    manager = SimulationManager()
    try:
        s1 = manager.create_session(ScenarioName.SURGE, seed=42)
        s2 = manager.create_session(ScenarioName.SURGE, seed=42)

        state1 = manager.step_session(s1["session_id"], 40)
        manager.step_session(s2["session_id"], 5)
        manager.step_session(s2["session_id"], 5)
        state2 = manager.step_session(s2["session_id"], 30)

        assert state1["virtual_time"] == DEFAULT_SIM_START + timedelta(minutes=40)
        assert state1["elapsed_minutes"] == 40
        assert _strip_session_id(state1) == _strip_session_id(state2)

        # Inject identical manual actions and continue stepping
        a1 = manager.apply_action(
            s1["session_id"], SimActionType.ADD_PATIENT, triage_level=TriageLevel.EMERGENCY
        )
        a2 = manager.apply_action(
            s2["session_id"], SimActionType.ADD_PATIENT, triage_level=TriageLevel.EMERGENCY
        )
        assert a1["entry"] == a2["entry"]

        final1 = manager.step_session(s1["session_id"], 15)
        final2 = manager.step_session(s2["session_id"], 15)
        assert _strip_session_id(final1) == _strip_session_id(final2)

        # Reset preserves mode and replays identically from tick 0
        manager.set_mode(s1["session_id"], SimulationMode.MIXED)
        reset_state = manager.reset_session(s1["session_id"])
        assert reset_state["mode"] == SimulationMode.MIXED.value
        assert reset_state["elapsed_minutes"] == 0
        assert reset_state["virtual_time"] == DEFAULT_SIM_START
        assert reset_state["waiting"] == []
        assert reset_state["active_entries"] == []
        assert [d["id"] for d in reset_state["doctors"]] == [1, 2, 3]

        replayed = manager.step_session(s1["session_id"], 40)
        assert replayed["mode"] == SimulationMode.MIXED.value
        expected_fresh = manager.create_session(
            ScenarioName.SURGE, seed=42, mode=SimulationMode.MIXED
        )
        expected_state = manager.step_session(expected_fresh["session_id"], 40)
        assert _strip_session_id(replayed) == _strip_session_id(expected_state)
    finally:
        manager.close_all()


def test_scenario_opd_day() -> None:
    """opd_day runs 3 active doctors with steady throughput and populated metrics."""
    manager = SimulationManager()
    try:
        created = manager.create_session(ScenarioName.OPD_DAY, seed=42)
        assert len(created["doctors"]) == 3
        state = manager.step_session(created["session_id"], 90)
        assert state["elapsed_minutes"] == 90
        assert all(doc["is_active"] for doc in state["doctors"])
        assert state["metrics"]["total_entries"] >= 10
        assert state["metrics"]["throughput_per_hour"] > 0
        assert state["metrics"]["service_mean_min"] is not None
    finally:
        manager.close_all()


def test_scenario_surge() -> None:
    """surge injects an Emergency spike during 21..30 that jumps ahead of waiting patients."""
    manager = SimulationManager()
    try:
        created = manager.create_session(ScenarioName.SURGE, seed=42)
        sid = created["session_id"]
        before = manager.step_session(sid, 20)
        before_emerg = before["metrics"]["by_triage"]["EMERGENCY"]["count"]

        during = manager.step_session(sid, 10)
        after_emerg = during["metrics"]["by_triage"]["EMERGENCY"]["count"]
        assert after_emerg - before_emerg >= 10

        # Waiting queue keeps Emergency entries ahead of Urgent/Routine
        if during["waiting"]:
            waiting_triages = [entry["triage_level"] for entry in during["waiting"]]
            if TriageLevel.EMERGENCY.value in waiting_triages and (
                TriageLevel.ROUTINE.value in waiting_triages
            ):
                first_routine = waiting_triages.index(TriageLevel.ROUTINE.value)
                last_emerg = (
                    len(waiting_triages)
                    - 1
                    - waiting_triages[::-1].index(TriageLevel.EMERGENCY.value)
                )
                assert last_emerg < first_routine
    finally:
        manager.close_all()


def test_scenario_staffing_finishes_current_and_blocks_calls_while_off_duty() -> None:
    """staffing lets off-duty doctors complete active patients and never call while inactive."""
    manager = SimulationManager()
    try:
        created = manager.create_session(ScenarioName.STAFFING, seed=42)
        sid = created["session_id"]

        # Before t=20, Doctor 2 is active
        state_19 = manager.step_session(sid, 19)
        doc2_at_19 = next(d for d in state_19["doctors"] if d["id"] == 2)
        assert doc2_at_19["is_active"] is True
        active_at_19 = doc2_at_19["current_entry"]
        assert active_at_19 is not None

        # At t=20, Doctor 2 goes off duty while still holding that active patient
        state_20 = manager.step_session(sid, 1)
        doc2_at_20 = next(d for d in state_20["doctors"] if d["id"] == 2)
        assert doc2_at_20["is_active"] is False

        # Step through both breaks and returns up to t=90
        manager.step_session(sid, 70)

        sim_session = manager._sessions[sid]
        with sim_session.session_factory() as db:
            events = list(db.scalars(select(QueueEvent).order_by(QueueEvent.id)).all())

            # Doctor 2 finished the patient held at t=19 after going off duty at t=20
            active_events = [
                e
                for e in events
                if e.entry_id == active_at_19["id"]
                and e.event_type in (EventType.COMPLETED.value, EventType.NO_SHOW.value)
            ]
            assert len(active_events) == 1
            assert active_events[0].occurred_at >= DEFAULT_SIM_START + timedelta(minutes=20)

            # Doctor 2 never called a patient during off-duty window [20, 55)
            doc2_off_start = DEFAULT_SIM_START + timedelta(minutes=20)
            doc2_off_end = DEFAULT_SIM_START + timedelta(minutes=55)
            doc2_bad_calls = [
                e
                for e in events
                if e.doctor_id == 2
                and e.event_type == EventType.CALLED.value
                and doc2_off_start <= e.occurred_at < doc2_off_end
            ]
            assert doc2_bad_calls == []

            # Doctor 3 never called a patient during off-duty window [35, 70)
            doc3_off_start = DEFAULT_SIM_START + timedelta(minutes=35)
            doc3_off_end = DEFAULT_SIM_START + timedelta(minutes=70)
            doc3_bad_calls = [
                e
                for e in events
                if e.doctor_id == 3
                and e.event_type == EventType.CALLED.value
                and doc3_off_start <= e.occurred_at < doc3_off_end
            ]
            assert doc3_bad_calls == []

            # Both doctors resumed calling after returning on duty
            assert any(
                e.doctor_id == 2
                and e.event_type == EventType.CALLED.value
                and e.occurred_at >= doc2_off_end
                for e in events
            )
            assert any(
                e.doctor_id == 3
                and e.event_type == EventType.CALLED.value
                and e.occurred_at >= doc3_off_end
                for e in events
            )
    finally:
        manager.close_all()


def test_scenario_no_show_aging_auto_no_show_and_priority_promotion() -> None:
    """no_show_aging triggers auto NO_SHOW after grace=10 and promotes waiters after aging=60."""
    manager = SimulationManager()
    try:
        created = manager.create_session(ScenarioName.NO_SHOW_AGING, seed=42)
        sid = created["session_id"]
        state = manager.step_session(sid, 150)

        assert state["metrics"]["no_show_rate"] > 0.15

        sim_session = manager._sessions[sid]
        with sim_session.session_factory() as db:
            entries = {e.id: e for e in db.scalars(select(QueueEntry)).all()}
            events = list(db.scalars(select(QueueEvent).order_by(QueueEvent.id)).all())

            # Verify auto NO_SHOW expirations occurred strictly after grace_minutes=10
            auto_no_shows = [
                e
                for e in events
                if e.event_type == EventType.NO_SHOW.value
                and entries[e.entry_id].called_at is not None
                and (e.occurred_at - entries[e.entry_id].called_at) > timedelta(minutes=10)
            ]
            assert len(auto_no_shows) >= 3

            # Verify priority promotion: a ROUTINE entry waited >= 60 min and achieved
            # promoted effective_level <= 2 (and was called ahead of a newer URGENT entry)
            promoted_calls = 0
            for ev in events:
                if ev.event_type != EventType.CALLED.value:
                    continue
                called = entries[ev.entry_id]
                if called.triage_level != TriageLevel.ROUTINE.value:
                    continue
                if effective_level(called.triage_level, called.arrived_at, ev.occurred_at, 60) < 3:
                    # Check if a newer URGENT entry was waiting at ev.occurred_at
                    newer_urgent_waiting = [
                        other
                        for other in entries.values()
                        if other.triage_level == TriageLevel.URGENT.value
                        and other.arrived_at <= ev.occurred_at
                        and (other.called_at is None or other.called_at > ev.occurred_at)
                    ]
                    if newer_urgent_waiting:
                        promoted_calls += 1
            assert promoted_calls >= 1
    finally:
        manager.close_all()


def test_scenario_full_day_all_phases_in_sequence() -> None:
    """full_day demonstrates surge, staffing break, auto NO_SHOW, and aging over 240 min."""
    manager = SimulationManager()
    try:
        created = manager.create_session(ScenarioName.FULL_DAY, seed=42)
        sid = created["session_id"]

        before_surge = manager.step_session(sid, 40)
        after_surge = manager.step_session(sid, 10)
        assert (
            after_surge["metrics"]["by_triage"]["EMERGENCY"]["count"]
            - before_surge["metrics"]["by_triage"]["EMERGENCY"]["count"]
            >= 10
        )

        # At t=95, both Doctor 2 (off at 81) and Doctor 3 (off at 95) are inactive
        at_95 = manager.step_session(sid, 45)
        doc_active_95 = {d["id"]: d["is_active"] for d in at_95["doctors"]}
        assert doc_active_95 == {1: True, 2: False, 3: False}

        # Complete full 240-minute day
        final = manager.step_session(sid, 145)
        assert final["elapsed_minutes"] == 240
        assert all(d["is_active"] for d in final["doctors"])
        assert final["metrics"]["no_show_rate"] > 0.05

        sim_session = manager._sessions[sid]
        with sim_session.session_factory() as db:
            entries = {e.id: e for e in db.scalars(select(QueueEntry)).all()}
            events = list(db.scalars(select(QueueEvent).order_by(QueueEvent.id)).all())

            # Auto NO_SHOW occurred
            assert any(
                e.event_type == EventType.NO_SHOW.value
                and entries[e.entry_id].called_at is not None
                and (e.occurred_at - entries[e.entry_id].called_at) > timedelta(minutes=10)
                for e in events
            )
            # Aging promotion occurred (ROUTINE waited >= 60 min -> effective_level < 3)
            assert any(
                e.event_type == EventType.CALLED.value
                and entries[e.entry_id].triage_level == TriageLevel.ROUTINE.value
                and effective_level(
                    entries[e.entry_id].triage_level,
                    entries[e.entry_id].arrived_at,
                    e.occurred_at,
                    60,
                )
                < 3
                for e in events
            )
    finally:
        manager.close_all()


def test_modes_manual_mixed_autoplay_and_action_injection() -> None:
    """Verify autoplay default, manual-only rules, mixed mode, and all 7 action payloads."""
    manager = SimulationManager()
    try:
        # Default mode is autoplay
        auto = manager.create_session(ScenarioName.OPD_DAY, seed=10)
        assert auto["mode"] == SimulationMode.AUTOPLAY.value

        # Manual mode: step does NOT generate arrivals or auto-call, but DOES expire called
        manual = manager.create_session(ScenarioName.OPD_DAY, seed=10, mode=SimulationMode.MANUAL)
        sid = manual["session_id"]
        stepped_empty = manager.step_session(sid, 15)
        assert stepped_empty["elapsed_minutes"] == 15
        assert stepped_empty["waiting"] == []
        assert stepped_empty["active_entries"] == []

        # Inject add_patient, add_doctor, call_next, start, complete, remove_doctor, no_show
        p1 = manager.apply_action(sid, SimActionType.ADD_PATIENT, triage_level=TriageLevel.URGENT)
        assert p1["action"] == SimActionType.ADD_PATIENT.value
        assert p1["entry"] is not None
        assert p1["doctor"] is None
        assert p1["state"]["mode"] == SimulationMode.MANUAL.value

        d4 = manager.apply_action(sid, SimActionType.ADD_DOCTOR, name="  Dr. Ada  ")
        assert d4["action"] == SimActionType.ADD_DOCTOR.value
        assert d4["entry"] is None
        assert d4["doctor"]["name"] == "Dr. Ada"
        doc4_id = d4["doctor"]["id"]

        d5 = manager.apply_action(sid, SimActionType.ADD_DOCTOR)
        assert d5["doctor"]["name"] == "Doctor 5"

        called1 = manager.apply_action(sid, SimActionType.CALL_NEXT, doctor_id=doc4_id)
        assert called1["entry"]["id"] == p1["entry"]["id"]
        assert called1["doctor"]["id"] == doc4_id
        assert called1["doctor"]["current_entry"]["id"] == p1["entry"]["id"]

        started1 = manager.apply_action(sid, SimActionType.START, entry_id=p1["entry"]["id"])
        assert started1["entry"]["status"] == Status.IN_SERVICE.value
        assert started1["doctor"] is None

        completed1 = manager.apply_action(sid, SimActionType.COMPLETE, entry_id=p1["entry"]["id"])
        assert completed1["entry"]["status"] == Status.COMPLETED.value
        assert completed1["doctor"] is None

        # Test manual expire_called after grace_minutes=10
        p2 = manager.apply_action(sid, SimActionType.ADD_PATIENT, triage_level=TriageLevel.ROUTINE)
        manager.apply_action(sid, SimActionType.CALL_NEXT, doctor_id=doc4_id)
        after_10 = manager.step_session(sid, 10)
        assert len(after_10["active_entries"]) == 1  # Not expired at exactly 10 min
        after_11 = manager.step_session(sid, 1)
        assert after_11["active_entries"] == []
        assert any(
            ev["entry_id"] == p2["entry"]["id"] and ev["event_type"] == EventType.NO_SHOW.value
            for ev in after_11["events"]
        )

        # Manual no_show action
        p3 = manager.apply_action(sid, SimActionType.ADD_PATIENT, triage_level=TriageLevel.ROUTINE)
        manager.apply_action(sid, SimActionType.CALL_NEXT, doctor_id=doc4_id)
        ns3 = manager.apply_action(sid, SimActionType.NO_SHOW, entry_id=p3["entry"]["id"])
        assert ns3["entry"]["status"] == Status.NO_SHOW.value
        assert ns3["doctor"] is None

        # Switch to mixed mode, remove_doctor idempotently while active patient finishes
        p4 = manager.apply_action(
            sid, SimActionType.ADD_PATIENT, triage_level=TriageLevel.EMERGENCY
        )
        manager.apply_action(sid, SimActionType.CALL_NEXT, doctor_id=doc4_id)
        manager.set_mode(sid, SimulationMode.MIXED)
        rem1 = manager.apply_action(sid, SimActionType.REMOVE_DOCTOR, doctor_id=doc4_id)
        rem2 = manager.apply_action(sid, SimActionType.REMOVE_DOCTOR, doctor_id=doc4_id)
        assert rem1["doctor"]["is_active"] is False
        assert rem1["doctor"]["current_entry"]["id"] == p4["entry"]["id"]
        assert rem2["doctor"]["is_active"] is False

        # Subsequent autoplay ticks in mixed mode finish p4 even though doc4 is inactive
        after_mixed = manager.step_session(sid, 25)
        assert after_mixed["mode"] == SimulationMode.MIXED.value
        doc4_after = next(d for d in after_mixed["doctors"] if d["id"] == doc4_id)
        assert doc4_after["is_active"] is False
        assert doc4_after["current_entry"] is None
    finally:
        manager.close_all()


def test_apply_action_error_atomicity() -> None:
    """Failed QueueService actions must not mutate rng or doctor_plans."""
    manager = SimulationManager()
    try:
        created = manager.create_session(ScenarioName.OPD_DAY, seed=42)
        sid = created["session_id"]
        manager.step_session(sid, 12)
        sim_session = manager._sessions[sid]

        rng_state_before = sim_session.rng.getstate()
        plans_before = dict(sim_session.doctor_plans)

        # QueueEmpty on call_next when queue is empty or DoctorBusy
        manager.apply_action(sid, SimActionType.ADD_PATIENT, triage_level=TriageLevel.ROUTINE)
        with pytest.raises((QueueEmpty, DoctorBusy)):
            manager.apply_action(sid, SimActionType.CALL_NEXT, doctor_id=1)

        # NotFound on missing entry / doctor
        with pytest.raises(NotFound):
            manager.apply_action(sid, SimActionType.START, entry_id=999999)
        with pytest.raises(NotFound):
            manager.apply_action(sid, SimActionType.REMOVE_DOCTOR, doctor_id=999)

        # InvalidTransition on completing a WAITING entry
        waiting_id = manager.get_session(sid)["waiting"][0]["id"]
        with pytest.raises(InvalidTransition):
            manager.apply_action(sid, SimActionType.COMPLETE, entry_id=waiting_id)

        assert sim_session.rng.getstate() == rng_state_before
        assert sim_session.doctor_plans == plans_before
    finally:
        manager.close_all()


def test_main_db_isolation_and_save_list_runs(session: Session) -> None:
    """Simulations never touch main DB queue tables; save_run releases lock before DB write."""
    manager = SimulationManager()
    try:
        created = manager.create_session(ScenarioName.SURGE, seed=42)
        sid = created["session_id"]
        manager.step_session(sid, 45)

        # Main DB queue tables remain completely empty
        assert session.query(Patient).count() == 0
        assert session.query(Doctor).count() == 0
        assert session.query(QueueEntry).count() == 0
        assert session.query(QueueEvent).count() == 0
        assert session.query(TicketCounter).count() == 0
        assert session.query(SimulationRun).count() == 0

        # Verify sim_session.lock is released before writing/committing to main_db
        sim_session = manager._sessions[sid]
        original_commit = session.commit
        lock_blocked_during_commit: list[bool] = []

        def check_lock_released() -> None:
            probe_result: list[bool] = []

            def probe() -> None:
                acquired = sim_session.lock.acquire(blocking=False)
                probe_result.append(acquired)
                if acquired:
                    sim_session.lock.release()

            t = threading.Thread(target=probe)
            t.start()
            t.join()
            lock_blocked_during_commit.append(not probe_result[0])
            original_commit()

        session.commit = check_lock_released  # type: ignore[method-assign]
        try:
            saved = manager.save_run(sid, session)
        finally:
            session.commit = original_commit  # type: ignore[method-assign]

        assert lock_blocked_during_commit == [False]
        assert saved["scenario"] == ScenarioName.SURGE.value
        assert saved["seed"] == 42
        assert saved["simulated_minutes"] == 45
        assert saved["final_virtual_time"] == DEFAULT_SIM_START + timedelta(minutes=45)
        assert saved["metrics"]["total_entries"] > 0

        # Queue tables still untouched in main DB
        assert session.query(Patient).count() == 0
        assert session.query(QueueEntry).count() == 0

        # Save a second scenario run and verify list_runs ordering & filtering
        s2 = manager.create_session(ScenarioName.OPD_DAY, seed=7)
        manager.step_session(s2["session_id"], 20)
        saved2 = manager.save_run(s2["session_id"], session)

        all_runs = manager.list_runs(session)
        assert [r["id"] for r in all_runs] == [saved2["id"], saved["id"]]

        surge_runs = manager.list_runs(session, scenario=ScenarioName.SURGE)
        assert [r["id"] for r in surge_runs] == [saved["id"]]
    finally:
        manager.close_all()


def test_session_limit_and_idle_expiration_with_dynamic_settings(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Enforce session limit and idle TTL dynamically via settings and dispose engines."""
    now = [100.0]
    monkeypatch.setattr(settings, "sim_max_sessions", 2)
    monkeypatch.setattr(settings, "sim_idle_ttl_seconds", 30.0)

    manager = get_simulation_manager()
    manager.close_all()
    original_mono = manager._monotonic_clock
    manager._monotonic_clock = lambda: now[0]
    try:
        s1 = manager.create_session(ScenarioName.OPD_DAY, seed=1)
        s2 = manager.create_session(ScenarioName.OPD_DAY, seed=2)
        with pytest.raises(SessionLimitReached):
            manager.create_session(ScenarioName.OPD_DAY, seed=3)

        # Touch s2 at t=120 so only s1 expires at t=130
        now[0] = 120.0
        manager.get_session(s2["session_id"])

        now[0] = 130.0
        s1_obj = manager._sessions[s1["session_id"]]
        s3 = manager.create_session(ScenarioName.OPD_DAY, seed=3)
        assert s1_obj.closed is True
        with pytest.raises(NotFound):
            manager.get_session(s1["session_id"])
        assert manager.get_session(s3["session_id"])["seed"] == 3
    finally:
        manager.close_all()
        manager._monotonic_clock = original_mono


def test_concurrent_stepping_and_blocking_purge_under_lock() -> None:
    """Concurrent threads share lock safely and purge waits for active step before dispose."""
    now = [0.0]
    manager = SimulationManager(
        max_sessions=5,
        idle_ttl_seconds=10.0,
        monotonic_clock=lambda: now[0],
    )
    try:
        s1 = manager.create_session(ScenarioName.OPD_DAY, seed=42)
        sid = s1["session_id"]

        # Concurrent stepping on the same session must serialize cleanly without SQLite errors
        errors: list[Exception] = []

        def worker() -> None:
            try:
                for _ in range(5):
                    manager.step_session(sid, 2)
            except Exception as exc:  # pragma: no cover - diagnostic capture
                errors.append(exc)

        threads = [threading.Thread(target=worker) for _ in range(4)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()

        assert errors == []
        assert manager.get_session(sid)["elapsed_minutes"] == 40

        # Verify purge blocks on s.lock while another operation holds s.lock
        sim_session = manager._sessions[sid]
        order: list[str] = []
        entered_lock = threading.Event()
        release_lock = threading.Event()

        def hold_session_lock() -> None:
            with sim_session.lock:
                order.append("holder_acquired")
                entered_lock.set()
                release_lock.wait(timeout=2.0)
                order.append("holder_releasing")

        holder = threading.Thread(target=hold_session_lock)
        holder.start()
        assert entered_lock.wait(timeout=2.0)

        # Advance monotonic clock past TTL and trigger purge via get_session on another thread
        now[0] = 20.0
        purger_done = threading.Event()

        def purge_via_lookup() -> None:
            order.append("purger_starting")
            with pytest.raises(NotFound):
                manager.get_session(sid)
            order.append("purger_finished")
            purger_done.set()

        purger = threading.Thread(target=purge_via_lookup)
        purger.start()
        time.sleep(0.05)
        # Purger must still be waiting on sim_session.lock before disposing!
        assert not purger_done.is_set()
        assert sim_session.closed is False

        release_lock.set()
        holder.join(timeout=2.0)
        purger.join(timeout=2.0)

        assert purger_done.is_set()
        assert sim_session.closed is True
        assert order.index("holder_releasing") < order.index("purger_finished")
    finally:
        manager.close_all()


def test_create_session_validates_signed_32_bit_seed() -> None:
    """create_session rejects non-int/bool and out-of-range 32-bit SQL INTEGER seeds."""
    manager = SimulationManager()
    try:
        for invalid_seed in (-2_147_483_649, 2_147_483_648, True, False, "42", 1.5):
            with pytest.raises(ValueError):
                manager.create_session(ScenarioName.OPD_DAY, seed=invalid_seed)  # type: ignore[arg-type]

        low = manager.create_session(ScenarioName.OPD_DAY, seed=-2_147_483_648)
        high = manager.create_session(ScenarioName.OPD_DAY, seed=2_147_483_647)
        assert low["seed"] == -2_147_483_648
        assert high["seed"] == 2_147_483_647
    finally:
        manager.close_all()
