"""Emergency room inheritance and automated simulation integration tests."""

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.api import dependencies
from app.enums import EventType, Status, TriageLevel
from app.main import app
from app.models import QueueEvent
from app.services.auto_sim_service import (
    AUTO_SIM_SCENARIO,
    reset_auto_sim_entries,
    run_auto_sim_step,
)
from app.services.queue_service import QueueService
from tests.auth_util import authenticate_client


def test_emergency_inherits_most_recent_patient_room(
    service: QueueService,
    doctors: list[object],
    clock: object,
    session: Session,
) -> None:
    """Patient A->R1, B->R2, C->R3, then Emergency D must inherit R3 (C's room)."""
    r3 = service.add_doctor("Room 105")
    a = service.register(TriageLevel.ROUTINE)
    service.call_next(doctors[0].id)  # type: ignore[attr-defined]
    clock.advance(seconds=10)  # type: ignore[attr-defined]

    b = service.register(TriageLevel.URGENT)
    service.call_next(doctors[1].id)  # type: ignore[attr-defined]
    clock.advance(seconds=10)  # type: ignore[attr-defined]

    c = service.register(TriageLevel.URGENT)
    service.call_next(r3.id)
    service.start(c.id)
    clock.advance(seconds=10)  # type: ignore[attr-defined]

    d = service.register(TriageLevel.EMERGENCY, auto_route=True)

    session.refresh(a)
    session.refresh(b)
    session.refresh(c)
    assert d.status == Status.CALLED.value
    assert d.doctor_id == r3.id
    assert c.status == Status.WAITING.value
    assert c.doctor_id is None
    assert service.repo.doctor_active_entry(r3.id).id == d.id  # type: ignore[union-attr]

    events = (
        session.query(QueueEvent).filter(QueueEvent.entry_id == d.id).order_by(QueueEvent.id).all()
    )
    assert events[-1].event_type == EventType.CALLED.value
    assert f"inherited from {c.ticket_code}" in (events[-1].detail or "")


def test_consecutive_emergencies_inherit_same_room(
    service: QueueService,
    doctors: list[object],
    clock: object,
    session: Session,
) -> None:
    """Consecutive emergencies inherit the room of the immediately preceding emergency."""
    p1 = service.register(TriageLevel.ROUTINE)
    service.call_next(doctors[1].id)  # type: ignore[attr-defined]
    clock.advance(seconds=10)  # type: ignore[attr-defined]

    e1 = service.register(TriageLevel.EMERGENCY, auto_route=True)
    assert e1.doctor_id == doctors[1].id  # type: ignore[attr-defined]
    clock.advance(seconds=10)  # type: ignore[attr-defined]
    e2 = service.register(TriageLevel.EMERGENCY, auto_route=True)

    session.refresh(p1)
    session.refresh(e1)
    assert e2.doctor_id == doctors[1].id  # type: ignore[attr-defined]
    assert e2.status == Status.CALLED.value
    assert e1.status == Status.WAITING.value


def test_auto_route_emergency_fallback_when_no_predecessor(
    service: QueueService,
    doctors: list[object],
) -> None:
    """With no previous patient, emergency falls back to the first free on-duty room."""
    emergency = service.register(TriageLevel.EMERGENCY, auto_route=True)

    assert emergency.status == Status.CALLED.value
    assert emergency.doctor_id == doctors[0].id  # type: ignore[attr-defined]


def test_auto_route_emergency_fallback_when_predecessor_unassigned_or_inactive(
    service: QueueService,
    doctors: list[object],
    clock: object,
) -> None:
    """When predecessor has no room or an inactive room, emergency falls back cleanly."""
    unassigned = service.register(TriageLevel.ROUTINE)
    assert unassigned.doctor_id is None
    clock.advance(seconds=10)  # type: ignore[attr-defined]

    e1 = service.register(TriageLevel.EMERGENCY, auto_route=True)
    assert e1.status == Status.CALLED.value
    assert e1.doctor_id == doctors[0].id  # type: ignore[attr-defined]

    # Mark doctors[0] inactive so e1's room is unavailable for e2.
    service.set_doctor_active(doctors[0].id, False)  # type: ignore[attr-defined]
    clock.advance(seconds=10)  # type: ignore[attr-defined]
    e2 = service.register(TriageLevel.EMERGENCY, auto_route=True)
    assert e2.status == Status.CALLED.value
    assert e2.doctor_id == doctors[1].id  # type: ignore[attr-defined]


def test_auto_sim_full_scenario_and_reset_preserves_real_patients(
    service: QueueService,
    doctors: list[object],
    clock: object,
    session: Session,
) -> None:
    """Automated simulation assesses, allocates, inherits emergency rooms, and resets cleanly."""
    real_patient = service.register(TriageLevel.ROUTINE)
    clock.advance(seconds=5)  # type: ignore[attr-defined]

    results = []
    for idx in range(len(AUTO_SIM_SCENARIO)):
        clock.advance(seconds=2)  # type: ignore[attr-defined]
        results.append(run_auto_sim_step(session, service, "test-sim-1", idx))

    assert len(results) == len(AUTO_SIM_SCENARIO)
    assert all(r["assessment"]["assessment_status"] == "Completed" for r in results)

    # P005 (index 4) and P009 (index 8) are emergencies that inherit P004 / P008 rooms.
    p004_room = results[3]["assigned_room"]
    p005 = results[4]
    assert p005["assessment"]["triage_level"] == 1
    if p004_room is not None:
        assert p005["inherited_room"] is True
        assert p005["assigned_room"] == p004_room

    cleared = reset_auto_sim_entries(session, service)
    assert cleared > 0

    session.refresh(real_patient)
    assert real_patient.status == Status.WAITING.value
    assert service.list_waiting() == [real_patient]


def test_api_auto_sim_endpoints(
    session: Session,
    clock: object,
    doctors: list[object],
) -> None:
    """HTTP /api/queue/auto-sim endpoints run steps and reset cleanly."""
    service = QueueService(session, clock=clock)  # type: ignore[arg-type]
    app.dependency_overrides[dependencies.get_service] = lambda: service
    app.dependency_overrides[dependencies.get_db] = lambda: session
    try:
        client = TestClient(app)
        authenticate_client(client, session, role="RECEPTIONIST")

        scen = client.get("/api/queue/auto-sim/scenario")
        assert scen.status_code == 200
        assert scen.json()["total_patients"] == len(AUTO_SIM_SCENARIO)

        step0 = client.post(
            "/api/queue/auto-sim/step",
            json={"session_id": "http-sim", "step_index": 0},
        )
        assert step0.status_code == 200
        assert step0.json()["patient_id"] == "P001"
        assert step0.json()["assigned_room"] == doctors[0].name  # type: ignore[attr-defined]

        reset = client.post("/api/queue/auto-sim/reset")
        assert reset.status_code == 200
        assert reset.json()["cleared"] == 1
        client.close()
    finally:
        app.dependency_overrides.clear()


def test_auto_sim_scenarios_and_priority_assignment(
    session: Session,
    clock: object,
    doctors: list[object],
) -> None:
    """Short (15), Standard (35), Extended (60), single-patient, and reset work via API."""
    service = QueueService(session, clock=clock)  # type: ignore[arg-type]
    app.dependency_overrides[dependencies.get_service] = lambda: service
    app.dependency_overrides[dependencies.get_db] = lambda: session
    try:
        client = TestClient(app)
        authenticate_client(client, session, role="RECEPTIONIST")

        # Default scenario is Standard (35 patients).
        default_scen = client.get("/api/queue/auto-sim/scenario")
        assert default_scen.status_code == 200
        default_body = default_scen.json()
        assert default_body["scenario"] == "standard"
        assert default_body["total_patients"] == 35
        assert [(s["id"], s["total_patients"]) for s in default_body["scenarios"]] == [
            ("short", 15),
            ("standard", 35),
            ("extended", 60),
        ]

        # Test 1: Single-patient workflow + reset + repeat.
        step0 = client.post(
            "/api/queue/auto-sim/step",
            json={"session_id": "single-sim", "step_index": 0},
        )
        assert step0.status_code == 200
        s0 = step0.json()
        assert s0["patient_id"] == "P001"
        assert s0["assessment"]["assessment_status"] == "Completed"
        assert s0["assigned_room"] == doctors[0].name  # type: ignore[attr-defined]
        assert s0["occupied_rooms"] == 1

        reset_single = client.post("/api/queue/auto-sim/reset")
        assert reset_single.status_code == 200
        assert reset_single.json()["cleared"] == 1

        # Test 2, 3, 4: Short (15), Standard (35), Extended (60) full runs.
        for mode, expected_count in (("short", 15), ("standard", 35), ("extended", 60)):
            scen = client.get(f"/api/queue/auto-sim/scenario?scenario={mode}")
            assert scen.status_code == 200
            assert scen.json()["total_patients"] == expected_count

            seen_tickets: set[str] = set()
            for idx in range(expected_count):
                clock.advance(seconds=2)  # type: ignore[attr-defined]
                res = client.post(
                    "/api/queue/auto-sim/step",
                    json={"session_id": f"sim-{mode}", "step_index": idx, "scenario": mode},
                )
                assert res.status_code == 200
                data = res.json()
                assert data["scenario"] == mode
                assert data["total_steps"] == expected_count
                assert data["assessment"]["assessment_status"] == "Completed"
                ticket = data["entry"]["ticket_code"]
                assert ticket not in seen_tickets
                seen_tickets.add(ticket)

            reset_res = client.post("/api/queue/auto-sim/reset")
            assert reset_res.status_code == 200

        bad = client.get("/api/queue/auto-sim/scenario?scenario=unknown")
        assert bad.status_code == 422
        client.close()
    finally:
        app.dependency_overrides.clear()


def test_consecutive_emergency_inheritance(
    service: QueueService,
    doctors: list[object],
    clock: object,
) -> None:
    """Consecutive emergencies inherit the same predecessor room without bypassing the rule."""
    # P001 routine takes Doctor 1, P002 urgent takes Doctor 2.
    p1 = service.register(TriageLevel.ROUTINE, auto_route=False)
    service.call_next(doctors[0].id)  # type: ignore[attr-defined]
    clock.advance(seconds=5)  # type: ignore[attr-defined]
    p2 = service.register(TriageLevel.URGENT, auto_route=False)
    service.call_next(doctors[1].id)  # type: ignore[attr-defined]
    assert p1.doctor_id == doctors[0].id  # type: ignore[attr-defined]
    assert p2.doctor_id == doctors[1].id  # type: ignore[attr-defined]

    # First emergency inherits Doctor 2 from P002.
    clock.advance(seconds=5)  # type: ignore[attr-defined]
    e1 = service.register(TriageLevel.EMERGENCY, auto_route=True)
    assert e1.doctor_id == doctors[1].id  # type: ignore[attr-defined]

    # Second consecutive emergency inherits Doctor 2 from e1.
    clock.advance(seconds=5)  # type: ignore[attr-defined]
    e2 = service.register(TriageLevel.EMERGENCY, auto_route=True)
    assert e2.doctor_id == doctors[1].id  # type: ignore[attr-defined]


def test_auto_sim_routes_to_matching_specialty_rooms_with_live3d_labels(
    session: Session,
    clock: object,
) -> None:
    """Simulated patients route to specialty rooms and emit canonical Live 3D room codes/titles."""
    from app.repositories import QueueRepository

    repo = QueueRepository(session)
    for room_name in (
        "OPD Room A",
        "OPD Room B",
        "Triage Bay",
        "Emergency Bay",
        "Fast Track",
        "OPD Room C",
        "Dressing Room",
        "Vaccination Desk",
    ):
        repo.add_doctor(room_name)
    session.commit()

    service = QueueService(session, clock=clock)  # type: ignore[arg-type]

    results = []
    for idx in range(10):
        clock.advance(seconds=2)  # type: ignore[attr-defined]
        results.append(run_auto_sim_step(session, service, "specialty-sim", idx))

    # P001 (Routine follow-up checkup) -> Fast Track / RM 106 / General Medicine
    assert results[0]["assigned_room"] == "Fast Track"
    assert results[0]["assigned_room_code"] == "RM 106"
    assert results[0]["assigned_room_title"] == "General Medicine"

    # P002 (Persistent fever and cough) -> OPD Room B / RM 102 / Pulmonology
    assert results[1]["assigned_room"] == "OPD Room B"
    assert results[1]["assigned_room_code"] == "RM 102"
    assert results[1]["assigned_room_title"] == "Pulmonology"

    # P003 (Acute abdominal pain) -> Triage Bay / RM 104 / Triage & Assessment
    assert results[2]["assigned_room"] == "Triage Bay"
    assert results[2]["assigned_room_code"] == "RM 104"
    assert results[2]["assigned_room_title"] == "Triage & Assessment"

    # P004 (Chest tightness) -> OPD Room A / RM 101 / Cardiology
    assert results[3]["assigned_room"] == "OPD Room A"
    assert results[3]["assigned_room_code"] == "RM 101"
    assert results[3]["assigned_room_title"] == "Cardiology"

    # P005 (Emergency) inherits P004's room (RM 101 · Cardiology) with matching labels.
    assert results[4]["inherited_room"] is True
    assert results[4]["assigned_room_code"] == "RM 101"
    assert results[4]["assigned_room_title"] == "Cardiology"
    assert results[4]["predecessor_room_code"] == "RM 101"
    assert results[4]["predecessor_room_title"] == "Cardiology"

    # P007 (Minor laceration) -> Dressing Room / RM 107 / Dressing & Procedures
    assert results[6]["assigned_room"] == "Dressing Room"
    assert results[6]["assigned_room_code"] == "RM 107"
    assert results[6]["assigned_room_title"] == "Dressing & Procedures"

    # P009 (Vaccination) -> Vaccination Desk / RM 108 / Vaccination & Preventive
    assert results[8]["assigned_room"] == "Vaccination Desk"
    assert results[8]["assigned_room_code"] == "RM 108"
    assert results[8]["assigned_room_title"] == "Vaccination & Preventive"

    # P010 (Blurred vision) -> OPD Room C / RM 103 / Ophthalmology
    assert results[9]["assigned_room"] == "OPD Room C"
    assert results[9]["assigned_room_code"] == "RM 103"
    assert results[9]["assigned_room_title"] == "Ophthalmology"

    # Lifecycle updates carry exact Live 3D room codes & titles too.
    assert any(u["room_code"] and u["room_title"] for r in results for u in r["lifecycle_updates"])

    reset_auto_sim_entries(session, service)


def test_auto_sim_floor_scoped_routes_only_to_requested_floor(
    session: Session,
    clock: object,
) -> None:
    """When floor is set (e.g. floor=3), patients route ONLY to RM 3XX rooms."""
    from app.repositories import QueueRepository

    repo = QueueRepository(session)
    repo.add_doctor("RM 101 · Cardiology")
    repo.add_doctor("RM 201 · Neurologist")
    repo.add_doctor("RM 301 · General Surgery")
    repo.add_doctor("RM 302 · Orthopedic Surgery")
    session.commit()

    service = QueueService(session, clock=clock)  # type: ignore[arg-type]

    r0 = run_auto_sim_step(session, service, "floor3-sim", 0, floor=3)
    clock.advance(seconds=2)  # type: ignore[attr-defined]
    r1 = run_auto_sim_step(session, service, "floor3-sim", 1, floor=3)
    clock.advance(seconds=2)  # type: ignore[attr-defined]
    # Step 4 is Emergency (P005) — must also stay strictly on Floor 3 or wait, never steal RM 101/201.
    r4 = run_auto_sim_step(session, service, "floor3-sim", 4, floor=3)

    assert r0["assigned_room_code"].startswith("RM 3")
    assert r1["assigned_room_code"].startswith("RM 3")
    assert r4["assigned_room_code"] is None or r4["assigned_room_code"].startswith("RM 3")

    reset_auto_sim_entries(session, service)


def test_auto_sim_emergency_does_not_pass_int4_overflow_id(
    session: Session,
    clock: object,
    doctors: list[object],
) -> None:
    """Emergency step predecessor lookup must never pass 10**12 to get_most_recent_predecessor."""
    service = QueueService(session, clock=clock)  # type: ignore[arg-type]
    original = service.repo.get_most_recent_predecessor

    def _guard(entry_id: int, arrived_at: object) -> object:
        assert entry_id <= 2_147_483_647, f"PostgreSQL INT4 overflow id passed: {entry_id}"
        return original(entry_id, arrived_at)  # type: ignore[arg-type]

    service.repo.get_most_recent_predecessor = _guard  # type: ignore[method-assign]

    for idx in range(5):
        clock.advance(seconds=2)  # type: ignore[attr-defined]
        res = run_auto_sim_step(session, service, "int4-guard-sim", idx)
        assert res["assessment"]["assessment_status"] == "Completed"

    reset_auto_sim_entries(session, service)
