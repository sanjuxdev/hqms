"""HTTP integration tests for the dev-only /api/sim simulation endpoints."""

from collections.abc import Generator
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.dependencies import get_simulation_manager
from app.config import settings
from app.database import get_db
from app.main import app
from app.models import Doctor, Patient, QueueEntry, QueueEvent, SimulationRun, TicketCounter
from app.services.queue_service import QueueService
from app.services.simulation_service import (
    SimulationManager,
)
from app.services.simulation_service import (
    get_simulation_manager as get_service_simulation_manager,
)
from tests.auth_util import authenticate_client


class FakeMonotonicClock:
    """Controllable monotonic clock for deterministic idle-TTL tests."""

    def __init__(self, initial: float = 1000.0) -> None:
        self.now = initial

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


@pytest.fixture
def sim_manager() -> Generator[SimulationManager, None, None]:
    """Provide an isolated SimulationManager that still reads dynamic settings."""
    manager = SimulationManager()
    try:
        yield manager
    finally:
        with manager._registry_lock:
            sessions = list(manager._sessions.values())
            manager._sessions.clear()
        for sim_session in sessions:
            with sim_session.lock:
                sim_session.closed = True
                sim_session.engine.dispose()


@pytest.fixture
def sim_client(
    session: Session, sim_manager: SimulationManager
) -> Generator[TestClient, None, None]:
    """Bind FastAPI to the isolated test DB session and isolated SimulationManager."""

    def override_get_db() -> Generator[Session, None, None]:
        yield session

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_simulation_manager] = lambda: sim_manager
    client = TestClient(app)
    authenticate_client(client, session, role="ADMIN")
    try:
        yield client
    finally:
        client.close()
        app.dependency_overrides.pop(get_db, None)
        app.dependency_overrides.pop(get_simulation_manager, None)


@pytest.fixture
def dev_client(sim_client: TestClient, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    """Enable HQMS_DEV=1 dynamically for simulation endpoint tests."""
    monkeypatch.setattr(settings, "dev_enabled", True)
    return sim_client


def _assert_utc_z(timestamp: str) -> None:
    assert timestamp.endswith("Z")
    parsed = datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
    assert parsed.tzinfo == timezone.utc


def _create_session(
    client: TestClient,
    *,
    scenario: str = "opd_day",
    seed: int = 42,
    mode: str | None = None,
) -> dict[str, object]:
    payload: dict[str, object] = {"scenario": scenario, "seed": seed}
    if mode is not None:
        payload["mode"] = mode
    response = client.post("/api/sim/sessions", json=payload)
    assert response.status_code == 201
    return response.json()


def test_simulation_endpoints_return_404_when_dev_disabled(
    sim_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """All /api/sim endpoints must return 404 unless HQMS_DEV=1 is enabled."""
    monkeypatch.setattr(settings, "dev_enabled", False)
    responses = [
        sim_client.post("/api/sim/sessions", json={"scenario": "opd_day", "seed": 1}),
        sim_client.get("/api/sim/sessions/missing"),
        sim_client.post("/api/sim/sessions/missing/mode", json={"mode": "manual"}),
        sim_client.post("/api/sim/sessions/missing/step", json={"minutes": 5}),
        sim_client.post(
            "/api/sim/sessions/missing/actions",
            json={"action": "add_patient", "triage_level": 1},
        ),
        sim_client.post("/api/sim/sessions/missing/reset"),
        sim_client.post("/api/sim/sessions/missing/save"),
        sim_client.get("/api/sim/runs"),
    ]
    for response in responses:
        assert response.status_code == 404


def test_get_simulation_manager_returns_singleton() -> None:
    """get_simulation_manager delegates to simulation_service's singleton."""
    first = get_simulation_manager()
    second = get_simulation_manager()
    assert isinstance(first, SimulationManager)
    assert first is second
    assert first is get_service_simulation_manager()


def test_all_eight_endpoints_and_utc_z_timestamps(dev_client: TestClient) -> None:
    """All 8 /api/sim endpoints work end-to-end with valid schemas and UTC Z timestamps."""
    created = _create_session(dev_client, scenario="opd_day", seed=7, mode="manual")
    session_id = str(created["session_id"])
    assert created["scenario"] == "opd_day"
    assert created["seed"] == 7
    assert created["mode"] == "manual"
    assert created["elapsed_minutes"] == 0
    assert created["waiting"] == []
    assert created["active_entries"] == []
    assert len(created["doctors"]) == 3
    _assert_utc_z(str(created["virtual_time"]))

    fetched = dev_client.get(f"/api/sim/sessions/{session_id}")
    assert fetched.status_code == 200
    assert fetched.json()["session_id"] == session_id

    # Manual actions: add_doctor (trimmed), add_patient, call_next, start, complete
    added_doc = dev_client.post(
        f"/api/sim/sessions/{session_id}/actions",
        json={"action": "add_doctor", "name": "  Dr. Ada  "},
    )
    assert added_doc.status_code == 200
    doc_payload = added_doc.json()
    assert doc_payload["action"] == "add_doctor"
    assert doc_payload["entry"] is None
    assert doc_payload["doctor"]["name"] == "Dr. Ada"
    new_doc_id = doc_payload["doctor"]["id"]

    added_patient = dev_client.post(
        f"/api/sim/sessions/{session_id}/actions",
        json={"action": "add_patient", "triage_level": 1},
    )
    assert added_patient.status_code == 200
    patient_payload = added_patient.json()
    assert patient_payload["doctor"] is None
    assert patient_payload["entry"]["ticket_code"] == "E-001"
    entry_id = patient_payload["entry"]["id"]
    _assert_utc_z(patient_payload["entry"]["arrived_at"])

    called = dev_client.post(
        f"/api/sim/sessions/{session_id}/actions",
        json={"action": "call_next", "doctor_id": new_doc_id},
    )
    assert called.status_code == 200
    assert called.json()["entry"]["status"] == "CALLED"
    assert called.json()["doctor"]["id"] == new_doc_id
    _assert_utc_z(called.json()["entry"]["called_at"])

    started = dev_client.post(
        f"/api/sim/sessions/{session_id}/actions",
        json={"action": "start", "entry_id": entry_id},
    )
    assert started.status_code == 200
    assert started.json()["entry"]["status"] == "IN_SERVICE"
    _assert_utc_z(started.json()["entry"]["started_at"])

    completed = dev_client.post(
        f"/api/sim/sessions/{session_id}/actions",
        json={"action": "complete", "entry_id": entry_id},
    )
    assert completed.status_code == 200
    assert completed.json()["entry"]["status"] == "COMPLETED"
    _assert_utc_z(completed.json()["entry"]["completed_at"])

    # Second patient for explicit no_show + remove_doctor
    second_patient = dev_client.post(
        f"/api/sim/sessions/{session_id}/actions",
        json={"action": "add_patient", "triage_level": 3},
    ).json()
    second_id = second_patient["entry"]["id"]
    dev_client.post(
        f"/api/sim/sessions/{session_id}/actions",
        json={"action": "call_next", "doctor_id": new_doc_id},
    )
    marked_no_show = dev_client.post(
        f"/api/sim/sessions/{session_id}/actions",
        json={"action": "no_show", "entry_id": second_id},
    )
    assert marked_no_show.status_code == 200
    assert marked_no_show.json()["entry"]["status"] == "NO_SHOW"

    removed_doc = dev_client.post(
        f"/api/sim/sessions/{session_id}/actions",
        json={"action": "remove_doctor", "doctor_id": new_doc_id},
    )
    assert removed_doc.status_code == 200
    assert removed_doc.json()["doctor"]["is_active"] is False
    assert removed_doc.json()["entry"] is None

    # Mode switch + step
    mode_resp = dev_client.post(
        f"/api/sim/sessions/{session_id}/mode",
        json={"mode": "mixed"},
    )
    assert mode_resp.status_code == 200
    assert mode_resp.json()["mode"] == "mixed"

    stepped = dev_client.post(
        f"/api/sim/sessions/{session_id}/step",
        json={"minutes": 15},
    )
    assert stepped.status_code == 200
    stepped_body = stepped.json()
    assert stepped_body["elapsed_minutes"] == 15
    _assert_utc_z(stepped_body["virtual_time"])
    assert len(stepped_body["events"]) > 0
    _assert_utc_z(stepped_body["events"][0]["occurred_at"])

    # Save & list runs
    saved = dev_client.post(f"/api/sim/sessions/{session_id}/save")
    assert saved.status_code == 201
    saved_body = saved.json()
    assert saved_body["scenario"] == "opd_day"
    assert saved_body["seed"] == 7
    assert saved_body["simulated_minutes"] == 15
    _assert_utc_z(saved_body["final_virtual_time"])
    _assert_utc_z(saved_body["created_at"])

    runs = dev_client.get("/api/sim/runs")
    assert runs.status_code == 200
    assert len(runs.json()) == 1
    assert runs.json()[0]["id"] == saved_body["id"]

    # Reset preserves mode, clears elapsed_minutes, waiting, active_entries, events
    reset_resp = dev_client.post(f"/api/sim/sessions/{session_id}/reset")
    assert reset_resp.status_code == 200
    reset_body = reset_resp.json()
    assert reset_body["mode"] == "mixed"
    assert reset_body["elapsed_minutes"] == 0
    assert reset_body["virtual_time"] == created["virtual_time"]
    assert reset_body["waiting"] == []
    assert reset_body["active_entries"] == []
    assert reset_body["events"] == []
    assert len(reset_body["doctors"]) == 3


@pytest.mark.parametrize(
    ("method", "path_suffix", "payload"),
    [
        ("POST", "/sessions", {"scenario": "opd_day", "seed": "42"}),
        ("POST", "/sessions", {"scenario": "opd_day", "seed": True}),
        ("POST", "/sessions", {"scenario": "opd_day", "seed": 1.5}),
        ("POST", "/sessions", {"scenario": "opd_day", "extra": 1}),
        ("POST", "/sessions", {"scenario": "unknown_scenario"}),
        ("POST", "/sessions", {"scenario": "opd_day", "mode": "turbo"}),
        ("POST", "/sessions/{id}/mode", {"mode": "invalid"}),
        ("POST", "/sessions/{id}/mode", {"mode": "manual", "extra": True}),
        ("POST", "/sessions/{id}/step", {"minutes": 0}),
        ("POST", "/sessions/{id}/step", {"minutes": -1}),
        ("POST", "/sessions/{id}/step", {"minutes": 721}),
        ("POST", "/sessions/{id}/step", {"minutes": "10"}),
        ("POST", "/sessions/{id}/step", {"minutes": True}),
        ("POST", "/sessions/{id}/step", {"minutes": 5.5}),
        ("POST", "/sessions/{id}/step", {"minutes": 5, "extra": 1}),
        ("POST", "/sessions/{id}/actions", {"action": "add_patient"}),
        ("POST", "/sessions/{id}/actions", {"action": "add_patient", "triage_level": "1"}),
        ("POST", "/sessions/{id}/actions", {"action": "add_patient", "triage_level": True}),
        ("POST", "/sessions/{id}/actions", {"action": "add_patient", "triage_level": False}),
        ("POST", "/sessions/{id}/actions", {"action": "add_patient", "triage_level": 1.0}),
        ("POST", "/sessions/{id}/actions", {"action": "add_patient", "triage_level": 4}),
        (
            "POST",
            "/sessions/{id}/actions",
            {"action": "add_patient", "triage_level": 1, "doctor_id": 1},
        ),
        ("POST", "/sessions/{id}/actions", {"action": "add_doctor", "name": ""}),
        ("POST", "/sessions/{id}/actions", {"action": "add_doctor", "name": "   "}),
        ("POST", "/sessions/{id}/actions", {"action": "add_doctor", "name": "x" * 51}),
        ("POST", "/sessions/{id}/actions", {"action": "add_doctor", "name": 123}),
        (
            "POST",
            "/sessions/{id}/actions",
            {"action": "add_doctor", "triage_level": 1},
        ),
        ("POST", "/sessions/{id}/actions", {"action": "remove_doctor"}),
        ("POST", "/sessions/{id}/actions", {"action": "remove_doctor", "doctor_id": "1"}),
        ("POST", "/sessions/{id}/actions", {"action": "remove_doctor", "doctor_id": True}),
        ("POST", "/sessions/{id}/actions", {"action": "remove_doctor", "doctor_id": 0}),
        (
            "POST",
            "/sessions/{id}/actions",
            {"action": "remove_doctor", "doctor_id": 1, "name": "Dr"},
        ),
        ("POST", "/sessions/{id}/actions", {"action": "call_next", "doctor_id": "1"}),
        ("POST", "/sessions/{id}/actions", {"action": "call_next", "doctor_id": True}),
        ("POST", "/sessions/{id}/actions", {"action": "call_next", "doctor_id": 1, "entry_id": 1}),
        ("POST", "/sessions/{id}/actions", {"action": "start"}),
        ("POST", "/sessions/{id}/actions", {"action": "start", "entry_id": "1"}),
        ("POST", "/sessions/{id}/actions", {"action": "start", "entry_id": True}),
        ("POST", "/sessions/{id}/actions", {"action": "start", "entry_id": 1, "doctor_id": 1}),
        ("POST", "/sessions/{id}/actions", {"action": "complete", "entry_id": 0}),
        ("POST", "/sessions/{id}/actions", {"action": "no_show", "entry_id": "2"}),
        (
            "POST",
            "/sessions/{id}/actions",
            {"action": "no_show", "entry_id": 1, "extra": "nope"},
        ),
    ],
)
def test_strict_request_validation_422(
    dev_client: TestClient,
    method: str,
    path_suffix: str,
    payload: dict[str, object],
) -> None:
    """Strict schemas reject string/bool coercions, extra fields, and invalid action payloads."""
    session_id = "placeholder"
    if "{id}" in path_suffix:
        session_id = str(_create_session(dev_client)["session_id"])
    path = f"/api/sim{path_suffix.replace('{id}', session_id)}"
    response = dev_client.request(method, path, json=payload)
    assert response.status_code == 422
    body = response.json()
    assert body["error"]["code"] == "VALIDATION_ERROR"
    assert "details" in body["error"]


def test_runs_query_validation_422(dev_client: TestClient) -> None:
    """GET /api/sim/runs validates scenario enum and limit bounds (1..200)."""
    bad_scenario = dev_client.get("/api/sim/runs?scenario=invalid")
    bad_low = dev_client.get("/api/sim/runs?limit=0")
    bad_high = dev_client.get("/api/sim/runs?limit=201")
    for resp in (bad_scenario, bad_low, bad_high):
        assert resp.status_code == 422
        assert resp.json()["error"]["code"] == "VALIDATION_ERROR"


def test_domain_errors_404_409_429(dev_client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    """Domain errors map cleanly to 404, 409, and 429 envelopes."""
    # Missing session -> 404 NOT_FOUND across all session-scoped routes
    for method, suffix, body in (
        ("GET", "/sessions/nope", None),
        ("POST", "/sessions/nope/mode", {"mode": "manual"}),
        ("POST", "/sessions/nope/step", {"minutes": 5}),
        ("POST", "/sessions/nope/actions", {"action": "add_patient", "triage_level": 1}),
        ("POST", "/sessions/nope/reset", None),
        ("POST", "/sessions/nope/save", None),
    ):
        resp = dev_client.request(method, f"/api/sim{suffix}", json=body)
        assert resp.status_code == 404
        assert resp.json()["error"]["code"] == "NOT_FOUND"

    # Session limit -> 429 SESSION_LIMIT_REACHED
    monkeypatch.setattr(settings, "sim_max_sessions", 2)
    s1 = _create_session(dev_client, mode="manual")
    _create_session(dev_client, mode="manual")
    over_limit = dev_client.post(
        "/api/sim/sessions",
        json={"scenario": "opd_day", "seed": 99},
    )
    assert over_limit.status_code == 429
    assert over_limit.json()["error"]["code"] == "SESSION_LIMIT_REACHED"

    sid = str(s1["session_id"])

    # Empty queue -> 404 QUEUE_EMPTY
    empty_call = dev_client.post(
        f"/api/sim/sessions/{sid}/actions",
        json={"action": "call_next", "doctor_id": 1},
    )
    assert empty_call.status_code == 404
    assert empty_call.json()["error"]["code"] == "QUEUE_EMPTY"

    # Unknown doctor / entry -> 404 NOT_FOUND
    missing_doc = dev_client.post(
        f"/api/sim/sessions/{sid}/actions",
        json={"action": "remove_doctor", "doctor_id": 999},
    )
    missing_entry = dev_client.post(
        f"/api/sim/sessions/{sid}/actions",
        json={"action": "start", "entry_id": 999},
    )
    assert missing_doc.status_code == missing_entry.status_code == 404
    assert missing_doc.json()["error"]["code"] == "NOT_FOUND"
    assert missing_entry.json()["error"]["code"] == "NOT_FOUND"

    # Add two patients and test DOCTOR_BUSY + INVALID_TRANSITION
    p1 = dev_client.post(
        f"/api/sim/sessions/{sid}/actions",
        json={"action": "add_patient", "triage_level": 2},
    ).json()["entry"]["id"]
    p2 = dev_client.post(
        f"/api/sim/sessions/{sid}/actions",
        json={"action": "add_patient", "triage_level": 3},
    ).json()["entry"]["id"]

    # Illegal transition WAITING -> COMPLETED => 409 INVALID_TRANSITION
    illegal = dev_client.post(
        f"/api/sim/sessions/{sid}/actions",
        json={"action": "complete", "entry_id": p1},
    )
    assert illegal.status_code == 409
    assert illegal.json()["error"]["code"] == "INVALID_TRANSITION"

    # Call p1 with doctor 1, then try calling p2 with busy doctor 1 => 409 DOCTOR_BUSY
    dev_client.post(
        f"/api/sim/sessions/{sid}/actions",
        json={"action": "call_next", "doctor_id": 1},
    )
    busy = dev_client.post(
        f"/api/sim/sessions/{sid}/actions",
        json={"action": "call_next", "doctor_id": 1},
    )
    assert busy.status_code == 409
    assert busy.json()["error"]["code"] == "DOCTOR_BUSY"

    # Off-duty doctor cannot call_next => 404 NOT_FOUND
    dev_client.post(
        f"/api/sim/sessions/{sid}/actions",
        json={"action": "remove_doctor", "doctor_id": 2},
    )
    off_duty_call = dev_client.post(
        f"/api/sim/sessions/{sid}/actions",
        json={"action": "call_next", "doctor_id": 2},
    )
    assert off_duty_call.status_code == 404
    assert off_duty_call.json()["error"]["code"] == "NOT_FOUND"
    assert p2 > 0


def test_modes_and_mode_switching_behavior(dev_client: TestClient) -> None:
    """Manual suppresses auto events; autoplay/mixed step events; actions keep mode."""
    # Default mode is autoplay
    auto = _create_session(dev_client, scenario="opd_day", seed=42)
    assert auto["mode"] == "autoplay"
    auto_id = str(auto["session_id"])

    # Action injection in autoplay keeps mode == autoplay
    injected = dev_client.post(
        f"/api/sim/sessions/{auto_id}/actions",
        json={"action": "add_patient", "triage_level": 1},
    )
    assert injected.status_code == 200
    assert injected.json()["state"]["mode"] == "autoplay"

    # Manual mode: step does not generate scheduled arrivals or auto-call waiting patients
    manual = _create_session(dev_client, scenario="opd_day", seed=42, mode="manual")
    manual_id = str(manual["session_id"])
    step_manual = dev_client.post(
        f"/api/sim/sessions/{manual_id}/step",
        json={"minutes": 30},
    ).json()
    assert step_manual["elapsed_minutes"] == 30
    assert step_manual["metrics"]["total_entries"] == 0
    assert step_manual["waiting"] == []
    assert step_manual["active_entries"] == []

    # Manual mode still runs expire_called on step
    p = dev_client.post(
        f"/api/sim/sessions/{manual_id}/actions",
        json={"action": "add_patient", "triage_level": 2},
    ).json()["entry"]
    dev_client.post(
        f"/api/sim/sessions/{manual_id}/actions",
        json={"action": "call_next", "doctor_id": 1},
    )
    expired_state = dev_client.post(
        f"/api/sim/sessions/{manual_id}/step",
        json={"minutes": 11},
    ).json()
    assert expired_state["active_entries"] == []
    assert any(
        ev["entry_id"] == p["id"] and ev["event_type"] == "NO_SHOW"
        for ev in expired_state["events"]
    )

    # Switch to mixed: scheduled arrivals and doctor work resume, manual actions allowed
    mixed_state = dev_client.post(
        f"/api/sim/sessions/{manual_id}/mode",
        json={"mode": "mixed"},
    ).json()
    assert mixed_state["mode"] == "mixed"
    mixed_stepped = dev_client.post(
        f"/api/sim/sessions/{manual_id}/step",
        json={"minutes": 40},
    ).json()
    assert mixed_stepped["metrics"]["total_entries"] > 1
    mixed_injected = dev_client.post(
        f"/api/sim/sessions/{manual_id}/actions",
        json={"action": "add_patient", "triage_level": 1},
    )
    assert mixed_injected.status_code == 200
    assert mixed_injected.json()["state"]["mode"] == "mixed"


def test_determinism_over_http(dev_client: TestClient) -> None:
    """Identical scenario, seed, steps, and injected actions yield identical state."""

    def run_sequence() -> dict[str, object]:
        created = _create_session(dev_client, scenario="surge", seed=123, mode="mixed")
        sid = str(created["session_id"])
        dev_client.post(f"/api/sim/sessions/{sid}/step", json={"minutes": 15})
        dev_client.post(
            f"/api/sim/sessions/{sid}/actions",
            json={"action": "add_patient", "triage_level": 2},
        )
        return dev_client.post(f"/api/sim/sessions/{sid}/step", json={"minutes": 20}).json()

    first = run_sequence()
    second = run_sequence()
    for field in (
        "scenario",
        "seed",
        "mode",
        "virtual_time",
        "elapsed_minutes",
        "doctors",
        "waiting",
        "active_entries",
        "metrics",
        "events",
    ):
        assert first[field] == second[field]


def test_real_queue_and_main_db_unchanged_by_simulation(
    dev_client: TestClient, session: Session
) -> None:
    """Simulation runs never write Patient, Doctor, QueueEntry, or QueueEvent to main DB."""
    # Seed real queue data in the main DB
    real_svc = QueueService(session)
    real_svc.add_doctor("Doctor 1")
    real_svc.add_doctor("Doctor 2")
    real_entry = real_svc.register(3)

    def counts() -> dict[str, int]:
        return {
            "patients": session.scalar(select(func.count(Patient.id))) or 0,
            "doctors": session.scalar(select(func.count(Doctor.id))) or 0,
            "entries": session.scalar(select(func.count(QueueEntry.id))) or 0,
            "events": session.scalar(select(func.count(QueueEvent.id))) or 0,
            "counters": session.scalar(select(func.count(TicketCounter.prefix))) or 0,
            "runs": session.scalar(select(func.count(SimulationRun.id))) or 0,
        }

    before = counts()
    assert before == {
        "patients": 1,
        "doctors": 2,
        "entries": 1,
        "events": 1,
        "counters": 1,
        "runs": 0,
    }

    # Run a full simulation with manual doctor/patient injections
    sim = _create_session(dev_client, scenario="full_day", seed=9, mode="mixed")
    sid = str(sim["session_id"])
    dev_client.post(f"/api/sim/sessions/{sid}/step", json={"minutes": 60})
    dev_client.post(
        f"/api/sim/sessions/{sid}/actions",
        json={"action": "add_doctor", "name": "Sim Only Doc"},
    )
    dev_client.post(
        f"/api/sim/sessions/{sid}/actions",
        json={"action": "add_patient", "triage_level": 1},
    )

    assert counts() == before
    assert [e["ticket_code"] for e in dev_client.get("/api/queue").json()] == [
        real_entry.ticket_code
    ]
    assert len(dev_client.get("/api/doctors").json()) == 2

    # Explicit save writes ONLY to simulation_runs
    saved = dev_client.post(f"/api/sim/sessions/{sid}/save")
    assert saved.status_code == 201
    after_save = counts()
    assert after_save["runs"] == 1
    assert {k: v for k, v in after_save.items() if k != "runs"} == {
        k: v for k, v in before.items() if k != "runs"
    }


def test_save_and_runs_filtering_and_ordering(dev_client: TestClient) -> None:
    """GET /api/sim/runs returns newest-first and supports scenario and limit filters."""
    s_opd = str(_create_session(dev_client, scenario="opd_day", seed=1)["session_id"])
    dev_client.post(f"/api/sim/sessions/{s_opd}/step", json={"minutes": 20})
    r1 = dev_client.post(f"/api/sim/sessions/{s_opd}/save").json()

    s_surge = str(_create_session(dev_client, scenario="surge", seed=2)["session_id"])
    dev_client.post(f"/api/sim/sessions/{s_surge}/step", json={"minutes": 30})
    r2 = dev_client.post(f"/api/sim/sessions/{s_surge}/save").json()

    s_opd2 = str(_create_session(dev_client, scenario="opd_day", seed=3)["session_id"])
    dev_client.post(f"/api/sim/sessions/{s_opd2}/step", json={"minutes": 10})
    r3 = dev_client.post(f"/api/sim/sessions/{s_opd2}/save").json()

    all_runs = dev_client.get("/api/sim/runs").json()
    assert [r["id"] for r in all_runs] == [r3["id"], r2["id"], r1["id"]]

    opd_runs = dev_client.get("/api/sim/runs?scenario=opd_day").json()
    assert [r["id"] for r in opd_runs] == [r3["id"], r1["id"]]

    limited = dev_client.get("/api/sim/runs?limit=2").json()
    assert [r["id"] for r in limited] == [r3["id"], r2["id"]]


def test_idle_session_expiration_via_http(
    session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Idle simulation sessions expire after sim_idle_ttl_seconds and free capacity."""
    fake_clock = FakeMonotonicClock(100.0)
    manager = SimulationManager(monotonic_clock=fake_clock)
    monkeypatch.setattr(settings, "dev_enabled", True)
    monkeypatch.setattr(settings, "sim_max_sessions", 1)
    monkeypatch.setattr(settings, "sim_idle_ttl_seconds", 60.0)

    def override_get_db() -> Generator[Session, None, None]:
        yield session

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_simulation_manager] = lambda: manager
    try:
        client = TestClient(app)
        authenticate_client(client, session, role="ADMIN")
        first = _create_session(client, scenario="opd_day", seed=1)
        first_id = str(first["session_id"])

        # Advance past TTL -> old session returns 404 and frees capacity for a new session
        fake_clock.advance(61.0)
        expired = client.get(f"/api/sim/sessions/{first_id}")
        assert expired.status_code == 404
        assert expired.json()["error"]["code"] == "NOT_FOUND"

        second = _create_session(client, scenario="surge", seed=2)
        assert second["session_id"] != first_id
    finally:
        app.dependency_overrides.pop(get_db, None)
        app.dependency_overrides.pop(get_simulation_manager, None)
        with manager._registry_lock:
            remaining = list(manager._sessions.values())
            manager._sessions.clear()
        for sim_session in remaining:
            with sim_session.lock:
                sim_session.closed = True
                sim_session.engine.dispose()


def test_large_seed_does_not_crash_save_with_overflow(dev_client: TestClient) -> None:
    """Seeds exceeding 32-bit signed SQL INTEGER bounds fail 422; boundary seeds save cleanly."""
    for bad_seed in (2**63, 2**31, -(2**31) - 1):
        resp = dev_client.post(
            "/api/sim/sessions",
            json={"scenario": "opd_day", "seed": bad_seed},
        )
        assert resp.status_code == 422
        assert resp.json()["error"]["code"] == "VALIDATION_ERROR"

    for valid_seed in (2**31 - 1, -(2**31)):
        created = dev_client.post(
            "/api/sim/sessions",
            json={"scenario": "opd_day", "seed": valid_seed},
        )
        assert created.status_code == 201
        session_id = created.json()["session_id"]
        save_resp = dev_client.post(f"/api/sim/sessions/{session_id}/save")
        assert save_resp.status_code == 201
        assert save_resp.json()["seed"] == valid_seed
