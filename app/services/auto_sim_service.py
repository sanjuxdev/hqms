"""Automated patient arrival, condition assessment, and room allocation simulation."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.domain import pick_next
from app.enums import EventType, PatientGender, Status, TriageLevel
from app.models import Doctor, QueueEntry, QueueEvent
from app.services.doctor_directory import resolve_doctor_profile
from app.services.queue_service import QueueService

WAITING_AREA_CAPACITY = 36

# Canonical Floor 1 room code + clinical title mapping shared with Live 3D (hospitalFloors.ts).
_ROOM_DISPLAY_HINTS: tuple[tuple[str, str, str], ...] = (
    ("opd room a", "RM 101", "Cardiology"),
    ("opd room b", "RM 102", "Pulmonology"),
    ("opd room c", "RM 103", "Ophthalmology"),
    ("triage bay", "RM 104", "Triage & Assessment"),
    ("emergency bay", "RM 105", "Emergency Medicine"),
    ("fast track", "RM 106", "General Medicine"),
    ("dressing room", "RM 107", "Dressing & Procedures"),
    ("vaccination desk", "RM 108", "Vaccination & Preventive"),
    ("dental", "RM 109", "Dentistry"),
)

# Transient per-entry specialty requirement so queued patients keep their routed room preference.
_SIM_ENTRY_PREFS: dict[int, str | None] = {}


def resolve_room_display(doctor: Doctor | None) -> tuple[str | None, str | None]:
    """Return canonical (room_code, room_title) matching Live 3D plaques."""
    if doctor is None:
        return None, None
    cleaned = doctor.name.strip()
    lower = cleaned.lower()
    if "·" in cleaned and lower.startswith("rm "):
        code_part, title_part = cleaned.split("·", 1)
        return code_part.strip().upper(), title_part.strip()
    for keyword, code, title in _ROOM_DISPLAY_HINTS:
        if keyword in lower:
            return code, title
    profile = resolve_doctor_profile(doctor.id, doctor.name)
    dept = str(profile.get("department") or "").strip()
    if dept and dept.lower() not in ("outpatient clinic", "general clinic"):
        return f"RM {100 + doctor.id}", dept
    return f"RM {100 + doctor.id}", doctor.name


@dataclass(frozen=True)
class SyntheticPatientSpec:
    """Deterministic synthetic patient definition for the automated simulation."""

    synthetic_id: str
    condition: str
    priority_label: str
    triage_level: TriageLevel
    gender: PatientGender
    age: int
    symptom: str
    room_preference: str | None = None


_BASE_AUTO_SIM_SCENARIO: tuple[SyntheticPatientSpec, ...] = (
    SyntheticPatientSpec(
        synthetic_id="P001",
        condition="Normal",
        priority_label="Low",
        triage_level=TriageLevel.ROUTINE,
        gender=PatientGender.FEMALE,
        age=29,
        symptom="Routine follow-up checkup",
        room_preference="General Medicine",
    ),
    SyntheticPatientSpec(
        synthetic_id="P002",
        condition="Moderate",
        priority_label="Moderate",
        triage_level=TriageLevel.URGENT,
        gender=PatientGender.MALE,
        age=44,
        symptom="Persistent fever and cough",
        room_preference="Pulmonology",
    ),
    SyntheticPatientSpec(
        synthetic_id="P003",
        condition="High",
        priority_label="High",
        triage_level=TriageLevel.URGENT,
        gender=PatientGender.FEMALE,
        age=52,
        symptom="Acute abdominal pain",
        room_preference="Triage",
    ),
    SyntheticPatientSpec(
        synthetic_id="P004",
        condition="Critical",
        priority_label="Critical",
        triage_level=TriageLevel.URGENT,
        gender=PatientGender.MALE,
        age=63,
        symptom="Chest tightness, stable vitals",
        room_preference="Cardiology",
    ),
    SyntheticPatientSpec(
        synthetic_id="P005",
        condition="Emergency",
        priority_label="Emergency",
        triage_level=TriageLevel.EMERGENCY,
        gender=PatientGender.OTHER,
        age=58,
        symptom="Sudden respiratory distress",
        room_preference="Emergency",
    ),
    SyntheticPatientSpec(
        synthetic_id="P006",
        condition="Low",
        priority_label="Low",
        triage_level=TriageLevel.ROUTINE,
        gender=PatientGender.FEMALE,
        age=35,
        symptom="Prescription refill consultation",
        room_preference="General Medicine",
    ),
    SyntheticPatientSpec(
        synthetic_id="P007",
        condition="Moderate",
        priority_label="Moderate",
        triage_level=TriageLevel.URGENT,
        gender=PatientGender.MALE,
        age=41,
        symptom="Minor laceration requiring dressing",
        room_preference="Dressing",
    ),
    SyntheticPatientSpec(
        synthetic_id="P008",
        condition="High",
        priority_label="High",
        triage_level=TriageLevel.URGENT,
        gender=PatientGender.FEMALE,
        age=47,
        symptom="High fever with dehydration",
        room_preference="Triage",
    ),
    SyntheticPatientSpec(
        synthetic_id="P009",
        condition="Normal",
        priority_label="Low",
        triage_level=TriageLevel.ROUTINE,
        gender=PatientGender.OTHER,
        age=24,
        symptom="Vaccination consultation",
        room_preference="Vaccination",
    ),
    SyntheticPatientSpec(
        synthetic_id="P010",
        condition="Moderate",
        priority_label="Moderate",
        triage_level=TriageLevel.URGENT,
        gender=PatientGender.MALE,
        age=38,
        symptom="Blurred vision and eye strain",
        room_preference="Ophthalmology",
    ),
    SyntheticPatientSpec(
        synthetic_id="P011",
        condition="Critical",
        priority_label="Critical",
        triage_level=TriageLevel.URGENT,
        gender=PatientGender.FEMALE,
        age=69,
        symptom="Severe headache and focal weakness",
        room_preference="Neurologist",
    ),
    SyntheticPatientSpec(
        synthetic_id="P012",
        condition="Emergency",
        priority_label="Emergency",
        triage_level=TriageLevel.EMERGENCY,
        gender=PatientGender.MALE,
        age=66,
        symptom="Severe allergic reaction",
        room_preference="Emergency",
    ),
    SyntheticPatientSpec(
        synthetic_id="P013",
        condition="Moderate",
        priority_label="Moderate",
        triage_level=TriageLevel.URGENT,
        gender=PatientGender.FEMALE,
        age=31,
        symptom="Knee joint pain after fall",
        room_preference="Orthopedic Surgery",
    ),
    SyntheticPatientSpec(
        synthetic_id="P014",
        condition="High",
        priority_label="High",
        triage_level=TriageLevel.URGENT,
        gender=PatientGender.MALE,
        age=55,
        symptom="Acute abdominal imaging consult",
        room_preference="Radiologist",
    ),
    SyntheticPatientSpec(
        synthetic_id="P015",
        condition="Normal",
        priority_label="Low",
        triage_level=TriageLevel.ROUTINE,
        gender=PatientGender.OTHER,
        age=27,
        symptom="Post-recovery physiotherapy review",
        room_preference="Physiatrist",
    ),
    SyntheticPatientSpec(
        synthetic_id="P016",
        condition="Moderate",
        priority_label="Moderate",
        triage_level=TriageLevel.URGENT,
        gender=PatientGender.FEMALE,
        age=34,
        symptom="Prenatal ultrasound checkup",
        room_preference="OB / Gynecology",
    ),
)


@dataclass(frozen=True)
class AutoSimScenarioDef:
    """Named automated simulation scenario metadata and patient sequence."""

    id: str
    title: str
    description: str
    patients: tuple[SyntheticPatientSpec, ...]


_EXTRA_TEMPLATES: tuple[tuple[str, str, TriageLevel, str, str | None], ...] = (
    ("Moderate", "Moderate", TriageLevel.URGENT, "Acute dental pain and swelling", "Dentistry"),
    ("Moderate", "Moderate", TriageLevel.URGENT, "Dizziness and nerve numbness", "Neurologist"),
    ("High", "High", TriageLevel.URGENT, "Chronic acid reflux & GI pain", "Gastroenterologist"),
    ("Normal", "Low", TriageLevel.ROUTINE, "Thyroid & diabetes follow-up", "Endocrinologist"),
    ("Normal", "Low", TriageLevel.ROUTINE, "Persistent skin rash consult", "Dermatologist"),
    ("Moderate", "Moderate", TriageLevel.URGENT, "Shoulder fracture evaluation", "Orthopedic Surgery"),
    ("High", "High", TriageLevel.URGENT, "Sinus congestion & throat pain", "Otolaryngologist"),
    ("Normal", "Low", TriageLevel.ROUTINE, "Pediatric wellness checkup", "Pediatrician"),
    ("Moderate", "Moderate", TriageLevel.URGENT, "Biopsy & pathology report review", "Pathologist"),
    ("Normal", "Low", TriageLevel.ROUTINE, "Anxiety & sleep counseling", "Psychiatrist"),
    ("Critical", "Critical", TriageLevel.URGENT, "ICU monitoring follow-up", "Intensivist"),
    ("Normal", "Low", TriageLevel.ROUTINE, "Chronic back pain management", "Pain Management"),
    ("High", "High", TriageLevel.URGENT, "Kidney function consultation", "Nephrologist"),
    ("Moderate", "Moderate", TriageLevel.URGENT, "Cardiac rhythm check", "Electrophysiologist"),
    ("Emergency", "Emergency", TriageLevel.EMERGENCY, "Sudden syncope and hypotension", "Emergency"),
    ("Normal", "Low", TriageLevel.ROUTINE, "Scheduled immunization", "Vaccination"),
    ("Moderate", "Moderate", TriageLevel.URGENT, "Wound dressing change", "Dressing"),
    ("High", "High", TriageLevel.URGENT, "Surgical hernia assessment", "General Surgery"),
    ("Moderate", "Moderate", TriageLevel.URGENT, "Chest CT scan review", "Radiologist"),
    ("Normal", "Low", TriageLevel.ROUTINE, "Senior mobility consultation", "Geriatrician"),
)
_GENDERS: tuple[PatientGender, ...] = (
    PatientGender.FEMALE,
    PatientGender.MALE,
    PatientGender.OTHER,
)


def _build_extended_patients(total: int) -> tuple[SyntheticPatientSpec, ...]:
    items = list(_BASE_AUTO_SIM_SCENARIO)
    for idx in range(len(items), total):
        cond, prio, triage, symptom, room_pref = _EXTRA_TEMPLATES[
            (idx - len(_BASE_AUTO_SIM_SCENARIO)) % len(_EXTRA_TEMPLATES)
        ]
        items.append(
            SyntheticPatientSpec(
                synthetic_id=f"P{idx + 1:03d}",
                condition=cond,
                priority_label=prio,
                triage_level=triage,
                gender=_GENDERS[idx % len(_GENDERS)],
                age=24 + ((idx * 7) % 52),
                symptom=symptom,
                room_preference=room_pref,
            )
        )
    return tuple(items)


_ALL_SCENARIO_PATIENTS: tuple[SyntheticPatientSpec, ...] = _build_extended_patients(60)

AUTO_SIM_SCENARIOS: dict[str, AutoSimScenarioDef] = {
    "short": AutoSimScenarioDef(
        id="short",
        title="Short",
        description=(
            "15 patients across Routine, Urgent, Critical, and Emergency tiers "
            "with room inheritance."
        ),
        patients=_ALL_SCENARIO_PATIENTS[:15],
    ),
    "standard": AutoSimScenarioDef(
        id="standard",
        title="Standard",
        description=(
            "35 patients with progressive arrivals, specialty routing, and "
            "multiple emergency room-inheritance cases."
        ),
        patients=_ALL_SCENARIO_PATIENTS[:35],
    ),
    "extended": AutoSimScenarioDef(
        id="extended",
        title="Extended",
        description=(
            "60-patient high-volume clinic run testing room turnover, capacity "
            "limits, and consecutive emergencies."
        ),
        patients=_ALL_SCENARIO_PATIENTS[:60],
    ),
}

AUTO_SIM_SCENARIO: tuple[SyntheticPatientSpec, ...] = AUTO_SIM_SCENARIOS["standard"].patients


def get_auto_sim_scenario_def(scenario_id: str | None = None) -> AutoSimScenarioDef:
    """Resolve an automated simulation scenario by id, defaulting to 'standard'."""
    key = (scenario_id or "standard").strip().lower()
    if key not in AUTO_SIM_SCENARIOS:
        raise ValueError(f"Unknown auto-simulation scenario: {scenario_id!r}")
    return AUTO_SIM_SCENARIOS[key]


def list_auto_sim_scenarios() -> list[dict[str, Any]]:
    """Return summary metadata for all automated simulation scenarios."""
    return [
        {
            "id": item.id,
            "title": item.title,
            "description": item.description,
            "total_patients": len(item.patients),
        }
        for item in AUTO_SIM_SCENARIOS.values()
    ]


def assess_patient_condition(spec: SyntheticPatientSpec) -> dict[str, Any]:
    """Assess a synthetic patient's condition and return a structured result."""
    requirements = [spec.room_preference] if spec.room_preference else []
    return {
        "patient_id": spec.synthetic_id,
        "condition": spec.condition,
        "priority": spec.priority_label,
        "triage_level": int(spec.triage_level),
        "assessment_status": "Completed",
        "room_requirements": requirements,
        "reason": f"Predefined {spec.condition.lower()} scenario condition: {spec.symptom}",
    }


def _pick_suitable_room(
    doctors: list[Doctor],
    busy_doctor_ids: set[int],
    preference: str | None,
    target_floor: int | None = None,
) -> tuple[Doctor | None, bool]:
    """Select an available on-duty room matching care requirements; optionally scoped to one floor."""
    free_doctors = [d for d in doctors if d.is_active and d.id not in busy_doctor_ids]
    if not free_doctors:
        return None, False

    if target_floor is not None:
        prefix = f"RM {target_floor}"
        floor_free = [
            d for d in free_doctors if (resolve_room_display(d)[0] or "").startswith(prefix)
        ]
        if not floor_free:
            return None, False
        free_doctors = floor_free

    def _floor_rank(doc: Doctor) -> tuple[int, int]:
        code, _ = resolve_room_display(doc)
        is_ground = 0 if (code and code.startswith("RM 1")) else 1
        return (is_ground, doc.id)

    ordered = sorted(free_doctors, key=_floor_rank)
    if preference:
        pref_lower = preference.lower()
        for doctor in ordered:
            _, room_title = resolve_room_display(doctor)
            profile = resolve_doctor_profile(doctor.id, doctor.name)
            haystack = " ".join(
                [
                    doctor.name.lower(),
                    (room_title or "").lower(),
                    str(profile.get("department") or "").lower(),
                    str(profile.get("designation") or "").lower(),
                ]
            )
            if pref_lower in haystack:
                return doctor, True
    return ordered[0], False


def _advance_sim_lifecycle(
    session: Session,
    queue_service: QueueService,
    session_id: str,
    step_index: int,
    target_floor: int | None = None,
) -> list[dict[str, Any]]:
    """Progress earlier simulation entries and return exact room transitions for the log."""
    updates: list[dict[str, Any]] = []
    sim_tag = f"sim:{session_id}"[:64]
    sim_entry_ids = list(
        session.scalars(
            select(QueueEvent.entry_id).where(
                QueueEvent.event_type == EventType.ARRIVED.value,
                QueueEvent.detail == sim_tag,
            )
        ).all()
    )
    if not sim_entry_ids:
        return updates

    now = queue_service.clock()
    doctors = queue_service.repo.list_doctors()
    doctor_map = {d.id: d for d in doctors}
    active_doctors = [d for d in doctors if d.is_active]
    active_entries = queue_service.repo.list_active_entries()
    busy_ids = {a.doctor_id for a in active_entries if a.doctor_id is not None}
    all_busy = bool(active_doctors) and all(d.id in busy_ids for d in active_doctors)

    # Complete an older IN_SERVICE simulation visit every 2 steps (starting at step 3)
    # or whenever all active rooms are occupied so rooms turn over and analytics populate.
    if step_index >= 3 and (step_index % 2 == 1 or all_busy):
        in_service = session.scalars(
            select(QueueEntry)
            .where(
                QueueEntry.id.in_(sim_entry_ids),
                QueueEntry.status == Status.IN_SERVICE.value,
            )
            .order_by(QueueEntry.started_at.asc(), QueueEntry.id.asc())
            .limit(1)
        ).first()
        if in_service is not None:
            complete_time = max(now, (in_service.started_at or now) + timedelta(minutes=6))
            queue_service.repo.set_status(in_service, Status.COMPLETED, complete_time)
            queue_service.repo.add_event(
                in_service.id,
                EventType.COMPLETED,
                Status.IN_SERVICE,
                Status.COMPLETED,
                in_service.doctor_id,
                complete_time,
                detail="sim visit completed",
            )
            session.commit()
            doc = doctor_map.get(in_service.doctor_id) if in_service.doctor_id else None
            r_code, r_title = resolve_room_display(doc)
            updates.append(
                {
                    "ticket_code": in_service.ticket_code,
                    "status": Status.COMPLETED.value,
                    "room_name": doc.name if doc else None,
                    "room_title": r_title,
                    "room_code": r_code,
                }
            )

    # Move oldest CALLED simulation entry into IN_SERVICE.
    if step_index >= 2:
        called = session.scalars(
            select(QueueEntry)
            .where(
                QueueEntry.id.in_(sim_entry_ids),
                QueueEntry.status == Status.CALLED.value,
            )
            .order_by(QueueEntry.called_at.asc(), QueueEntry.id.asc())
            .limit(1)
        ).first()
        if called is not None:
            start_time = max(now, (called.called_at or now) + timedelta(minutes=2))
            queue_service.repo.set_status(called, Status.IN_SERVICE, start_time)
            queue_service.repo.add_event(
                called.id,
                EventType.STARTED,
                Status.CALLED,
                Status.IN_SERVICE,
                called.doctor_id,
                start_time,
                detail="sim service started",
            )
            session.commit()
            doc = doctor_map.get(called.doctor_id) if called.doctor_id else None
            r_code, r_title = resolve_room_display(doc)
            updates.append(
                {
                    "ticket_code": called.ticket_code,
                    "status": Status.IN_SERVICE.value,
                    "room_name": doc.name if doc else None,
                    "room_title": r_title,
                    "room_code": r_code,
                }
            )

    # Assign waiting simulation entries to matching free rooms in strict priority order
    # without touching non-simulation (real) waiting patients.
    while True:
        active_entries = queue_service.repo.list_active_entries()
        busy_ids = {a.doctor_id for a in active_entries if a.doctor_id is not None}
        sim_waiting = list(
            session.scalars(
                select(QueueEntry).where(
                    QueueEntry.id.in_(sim_entry_ids),
                    QueueEntry.status == Status.WAITING.value,
                )
            ).all()
        )
        candidate = pick_next(sim_waiting, now, queue_service.aging_minutes)
        if candidate is None:
            break
        pref = _SIM_ENTRY_PREFS.get(candidate.id)
        chosen, _ = _pick_suitable_room(doctors, busy_ids, pref, target_floor=target_floor)
        if chosen is None:
            break
        if not queue_service.repo.claim(candidate.id, chosen.id, now):
            break
        queue_service.repo.add_event(
            candidate.id,
            EventType.CALLED,
            Status.WAITING,
            Status.CALLED,
            chosen.id,
            now,
            detail="sim priority queue call",
        )
        session.commit()
        r_code, r_title = resolve_room_display(chosen)
        updates.append(
            {
                "ticket_code": candidate.ticket_code,
                "status": Status.CALLED.value,
                "room_name": chosen.name,
                "room_title": r_title,
                "room_code": r_code,
            }
        )

    return updates


def run_auto_sim_step(
    session: Session,
    queue_service: QueueService,
    session_id: str,
    step_index: int,
    scenario: str | None = None,
    floor: int | None = None,
) -> dict[str, Any]:
    """Execute one patient arrival, assessment, and room/waiting-area allocation step."""
    scenario_def = get_auto_sim_scenario_def(scenario)
    if step_index < 0 or step_index >= len(scenario_def.patients):
        raise ValueError(f"step_index {step_index} out of range for scenario {scenario_def.id}")

    lifecycle_updates = _advance_sim_lifecycle(
        session, queue_service, session_id, step_index, target_floor=floor
    )

    spec = scenario_def.patients[step_index]
    assessment = assess_patient_condition(spec)
    arrival_tag = f"sim:{session_id}"[:64]

    # Capture predecessor room BEFORE register() safely without overflowing PostgreSQL INT4.
    pred_snapshot_ticket: str | None = None
    pred_snapshot_doctor_id: int | None = None
    if spec.triage_level == TriageLevel.EMERGENCY and floor is None:
        now_snap = queue_service.clock()
        pred_before = session.scalars(
            select(QueueEntry)
            .where(QueueEntry.arrived_at <= now_snap)
            .order_by(QueueEntry.arrived_at.desc(), QueueEntry.id.desc())
            .limit(1)
        ).first()
        if pred_before is not None:
            pred_snapshot_ticket = pred_before.ticket_code
            pred_snapshot_doctor_id = pred_before.doctor_id

    # When floor-scoped, register without global auto_route so patient routes ONLY to that floor.
    entry = queue_service.register(
        spec.triage_level,
        spec.gender,
        auto_route=(floor is None),
        arrival_detail=arrival_tag,
        is_simulation=True,
        source=arrival_tag,
    )
    _SIM_ENTRY_PREFS[entry.id] = spec.room_preference

    predecessor_ticket: str | None = pred_snapshot_ticket
    predecessor_room_name: str | None = None
    predecessor_room_code: str | None = None
    predecessor_room_title: str | None = None
    inherited_room = False
    routing_reason: str | None = None

    doctors = queue_service.repo.list_doctors()
    doctor_map = {d.id: d for d in doctors}

    if spec.triage_level == TriageLevel.EMERGENCY and floor is None:
        if pred_snapshot_doctor_id is not None and pred_snapshot_doctor_id in doctor_map:
            pred_doc = doctor_map[pred_snapshot_doctor_id]
            predecessor_room_name = pred_doc.name
            predecessor_room_code, predecessor_room_title = resolve_room_display(pred_doc)
            inherited_room = entry.doctor_id == pred_snapshot_doctor_id
            if inherited_room:
                routing_reason = (
                    f"Inherited {predecessor_room_code} · {predecessor_room_title} "
                    f"from {predecessor_ticket}"
                )
        if not routing_reason and entry.doctor_id is not None and entry.doctor_id in doctor_map:
            code, title = resolve_room_display(doctor_map[entry.doctor_id])
            routing_reason = f"Emergency fallback to {code} · {title}"
    elif entry.status == Status.WAITING.value:
        # Allocate to a matching specialty room (scoped to `floor` when specified),
        # otherwise fall back to an available room, or seat in waiting hall up to capacity.
        now = queue_service.clock()
        active_entries = queue_service.repo.list_active_entries()
        busy_ids = {a.doctor_id for a in active_entries if a.doctor_id is not None}
        chosen, matched_pref = _pick_suitable_room(
            doctors, busy_ids, spec.room_preference, target_floor=floor
        )
        if chosen is not None and queue_service.repo.claim(entry.id, chosen.id, now):
            queue_service.repo.add_event(
                entry.id,
                EventType.CALLED,
                Status.WAITING,
                Status.CALLED,
                chosen.id,
                now,
                detail=f"sim auto-allocated {spec.synthetic_id}"[:64],
            )
            session.commit()
            session.refresh(entry)
            code, title = resolve_room_display(chosen)
            if matched_pref and spec.room_preference:
                routing_reason = f"Matched {code} · {title}"
            elif floor is not None:
                routing_reason = f"Assigned on Floor {floor} to {code} · {title}"
            elif spec.room_preference:
                routing_reason = f"Preferred {spec.room_preference} busy — routed to {code} · {title}"
            else:
                routing_reason = f"Assigned to available room {code} · {title}"
        else:
            waiting_now = len(queue_service.repo.list_waiting())
            if waiting_now > WAITING_AREA_CAPACITY:
                queue_service.repo.set_status(entry, Status.CANCELLED, now)
                queue_service.repo.add_event(
                    entry.id,
                    EventType.CANCELLED,
                    Status.WAITING,
                    Status.CANCELLED,
                    None,
                    now,
                    detail="waiting area at full capacity",
                )
                session.commit()
                session.refresh(entry)
                routing_reason = f"Waiting hall full ({WAITING_AREA_CAPACITY} seats)"
            else:
                routing_reason = (
                    f"All active rooms busy — waiting for {spec.room_preference or 'next free room'}"
                )

    assigned_doc = (
        doctor_map[entry.doctor_id]
        if entry.doctor_id is not None and entry.doctor_id in doctor_map
        else None
    )
    assigned_room_name = assigned_doc.name if assigned_doc else None
    assigned_room_code, assigned_room_title = resolve_room_display(assigned_doc)
    waiting_count = len(queue_service.repo.list_waiting())
    active_entries_after = queue_service.repo.list_active_entries()
    active_doctor_ids = {d.id for d in doctors if d.is_active}
    occupied_rooms = len(
        {
            a.doctor_id
            for a in active_entries_after
            if a.doctor_id is not None and a.doctor_id in active_doctor_ids
        }
    )

    return {
        "scenario": scenario_def.id,
        "scenario_title": scenario_def.title,
        "step_index": step_index,
        "total_steps": len(scenario_def.patients),
        "patient_id": spec.synthetic_id,
        "age": spec.age,
        "symptom": spec.symptom,
        "entry": entry,
        "assessment": assessment,
        "assigned_room": assigned_room_name,
        "assigned_room_id": entry.doctor_id,
        "assigned_room_title": assigned_room_title,
        "assigned_room_code": assigned_room_code,
        "predecessor_ticket": predecessor_ticket,
        "predecessor_room": predecessor_room_name,
        "predecessor_room_title": predecessor_room_title,
        "predecessor_room_code": predecessor_room_code,
        "inherited_room": inherited_room,
        "routing_reason": routing_reason,
        "lifecycle_updates": lifecycle_updates,
        "waiting_count": waiting_count,
        "waiting_capacity": WAITING_AREA_CAPACITY,
        "occupied_rooms": occupied_rooms,
        "total_active_rooms": len(active_doctor_ids),
    }


def reset_auto_sim_entries(session: Session, queue_service: QueueService) -> int:
    """Safely clear active/waiting simulation-tagged entries without touching real patients."""
    sim_entry_ids = list(
        session.scalars(
            select(QueueEvent.entry_id)
            .where(
                QueueEvent.event_type == EventType.ARRIVED.value,
                QueueEvent.detail.like("sim:%"),
            )
            .distinct()
        ).all()
    )
    if not sim_entry_ids:
        return 0

    now = queue_service.clock()
    entries = list(
        session.scalars(
            select(QueueEntry).where(
                QueueEntry.id.in_(sim_entry_ids),
                QueueEntry.status.in_(
                    [Status.WAITING.value, Status.CALLED.value, Status.IN_SERVICE.value]
                ),
            )
        ).all()
    )
    cleared = 0
    for entry in entries:
        _SIM_ENTRY_PREFS.pop(entry.id, None)
        prev_status = entry.status
        new_status = Status.CANCELLED if prev_status == Status.WAITING.value else Status.COMPLETED
        event_type = EventType.CANCELLED if new_status == Status.CANCELLED else EventType.COMPLETED
        queue_service.repo.set_status(entry, new_status, now)
        queue_service.repo.add_event(
            entry.id,
            event_type,
            prev_status,
            new_status,
            entry.doctor_id,
            now,
            detail="sim-reset",
        )
        cleared += 1
    session.commit()
    return cleared
