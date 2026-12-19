"""Professional healthcare directory metadata and avatar resolution."""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any


@dataclass(frozen=True)
class DoctorProfile:
    """Public specialist profile for a clinic doctor/room."""

    slot: int
    display_name: str
    designation: str
    department: str
    avatar_url: str
    experience_years: int
    bio: str


PROFESSIONAL_DOCTORS: tuple[DoctorProfile, ...] = (
    DoctorProfile(
        slot=1,
        display_name="Dr. Elena Vance",
        designation="Chief Cardiologist",
        department="Cardiology",
        avatar_url="/avatars/dr-elena.svg",
        experience_years=14,
        bio="Leads acute cardiac triage, chest-pain stabilization, and inpatient consults.",
    ),
    DoctorProfile(
        slot=2,
        display_name="Dr. Marcus Thorne",
        designation="Senior Emergency Physician",
        department="Emergency Medicine",
        avatar_url="/avatars/dr-marcus.svg",
        experience_years=11,
        bio="Directs rapid emergency intake, trauma resuscitation, and priority escalation.",
    ),
    DoctorProfile(
        slot=3,
        display_name="Dr. Priya Nair",
        designation="Consultant Pulmonologist",
        department="Pulmonology",
        avatar_url="/avatars/dr-priya.svg",
        experience_years=10,
        bio="Specializes in acute respiratory distress, COPD care, and airway management.",
    ),
    DoctorProfile(
        slot=4,
        display_name="Dr. Julian Reyes",
        designation="Ophthalmology Specialist",
        department="Ophthalmology",
        avatar_url="/avatars/dr-julian.svg",
        experience_years=9,
        bio="Provides urgent ocular trauma evaluation and comprehensive vision diagnostics.",
    ),
    DoctorProfile(
        slot=5,
        display_name="Dr. Sophia Chen",
        designation="Wound Care & Dressing Lead",
        department="Dressing & Procedures",
        avatar_url="/avatars/dr-sophia.svg",
        experience_years=8,
        bio="Manages surgical dressings, laceration repair, and minor outpatient procedures.",
    ),
    DoctorProfile(
        slot=6,
        display_name="Dr. David Okafor",
        designation="Preventive & Immunization Lead",
        department="Vaccination & Preventive",
        avatar_url="/avatars/dr-david.svg",
        experience_years=12,
        bio="Oversees adult and pediatric vaccination clinics and routine wellness screening.",
    ),
    DoctorProfile(
        slot=7,
        display_name="Dr. Clara Lindqvist",
        designation="Internal Medicine Physician",
        department="General Medicine",
        avatar_url="/avatars/dr-clara.svg",
        experience_years=13,
        bio="Handles complex multi-system diagnostics, febrile illness, and chronic care.",
    ),
    DoctorProfile(
        slot=8,
        display_name="Dr. Arjun Mehta",
        designation="Dental & Oral Surgeon",
        department="Dentistry",
        avatar_url="/avatars/dr-arjun.svg",
        experience_years=9,
        bio="Treats acute dental pain, oral infections, and maxillofacial emergencies.",
    ),
)

_BY_NAME_LOWER = {profile.display_name.lower(): profile for profile in PROFESSIONAL_DOCTORS}

_ROOM_PROFILE_HINTS: tuple[tuple[str, int, str, str, str], ...] = (
    ("opd room a", 0, "Cardiology", "Chief Cardiologist", "Leads acute cardiac triage, chest-pain stabilization, and inpatient consults."),
    ("opd room b", 2, "Pulmonology", "Consultant Pulmonologist", "Specializes in acute respiratory distress, COPD care, and airway management."),
    ("opd room c", 3, "Ophthalmology", "Ophthalmology Specialist", "Provides urgent ocular trauma evaluation and comprehensive vision diagnostics."),
    ("triage bay", 7, "Triage & Assessment", "Acute Triage Physician", "Handles initial vitals, acuity screening, and rapid priority routing."),
    ("emergency bay", 1, "Emergency Medicine", "Senior Emergency Physician", "Directs rapid emergency intake, trauma resuscitation, and priority escalation."),
    ("fast track", 6, "General Medicine", "Fast Track Physician", "Manages low-acuity outpatient consultations and rapid same-day care."),
    ("dressing room", 4, "Dressing & Procedures", "Wound Care & Dressing Lead", "Manages surgical dressings, laceration repair, and minor outpatient procedures."),
    ("vaccination desk", 5, "Vaccination & Preventive", "Preventive & Immunization Lead", "Oversees adult and pediatric vaccination clinics and routine wellness screening."),
    ("dental clinic", 7, "Dentistry", "Dental & Oral Surgeon", "Treats acute dental pain, oral infections, and maxillofacial emergencies."),
    ("dentistry", 7, "Dentistry", "Dental & Oral Surgeon", "Treats acute dental pain, oral infections, and maxillofacial emergencies."),
)

# Full 62-suite canonical roster matching frontend hospitalFloors.ts 1-to-1.
_UPPER_FIRST_NAMES: tuple[str, ...] = (
    "Amara", "Noah", "Lina", "Owen", "Maya", "Theo", "Nadia", "Felix",
    "Iris", "Rohan", "Sofia", "Ethan", "Zara", "Leo", "Ananya", "Lucas",
    "Hannah", "Vikram", "Chloe", "Aarav", "Mei", "Samuel", "Nora", "Kabir",
)
_UPPER_LAST_NAMES: tuple[str, ...] = (
    "Boateng", "Hart", "Ibrahim", "Novak", "Park", "Silva", "Kowalski", "Rossi",
    "Bennett", "Kaur", "Moreau", "Fischer", "Patel", "Kim", "Haddad", "Sato",
    "Desai", "Mendez", "Alvarez", "Bhat", "Sharma", "Clark", "Verma", "Rao",
)

# (room_name, floor, room_code, department)
HOSPITAL_SUITE_SPECS: tuple[tuple[str, int, str, str], ...] = (
    # Floor 1 — Ground OPD & Emergency (9 live rooms)
    ("OPD Room A", 1, "RM 101", "Cardiology"),
    ("OPD Room B", 1, "RM 102", "Pulmonology"),
    ("OPD Room C", 1, "RM 103", "Ophthalmology"),
    ("Triage Bay", 1, "RM 104", "Triage & Assessment"),
    ("Emergency Bay", 1, "RM 105", "Emergency Medicine"),
    ("Fast Track", 1, "RM 106", "General Medicine"),
    ("Dressing Room", 1, "RM 107", "Dressing & Procedures"),
    ("Vaccination Desk", 1, "RM 108", "Vaccination & Preventive"),
    ("Dental Clinic", 1, "RM 109", "Dentistry"),
    # Floor 2 — Medical Specialties (16 suites)
    ("RM 201 · Cardiologist", 2, "RM 201", "Cardiologist"),
    ("RM 202 · Interventional Cardiologist", 2, "RM 202", "Interventional Cardiologist"),
    ("RM 203 · Electrophysiologist", 2, "RM 203", "Electrophysiologist"),
    ("RM 204 · Neurologist", 2, "RM 204", "Neurologist"),
    ("RM 205 · Gastroenterologist", 2, "RM 205", "Gastroenterologist"),
    ("RM 206 · Hepatologist", 2, "RM 206", "Hepatologist"),
    ("RM 207 · Pulmonologist", 2, "RM 207", "Pulmonologist"),
    ("RM 208 · Sleep Medicine", 2, "RM 208", "Sleep Medicine"),
    ("RM 209 · Nephrologist", 2, "RM 209", "Nephrologist"),
    ("RM 210 · Endocrinologist", 2, "RM 210", "Endocrinologist"),
    ("RM 211 · Medical Oncologist", 2, "RM 211", "Medical Oncologist"),
    ("RM 212 · Hematologist", 2, "RM 212", "Hematologist"),
    ("RM 213 · Rheumatologist", 2, "RM 213", "Rheumatologist"),
    ("RM 214 · Infectious Disease", 2, "RM 214", "Infectious Disease"),
    ("RM 215 · Dermatologist", 2, "RM 215", "Dermatologist"),
    ("RM 216 · Allergy & Immunology", 2, "RM 216", "Allergy & Immunology"),
    # Floor 3 — Surgical Wing (14 suites)
    ("RM 301 · General Surgery", 3, "RM 301", "General Surgery"),
    ("RM 302 · Cardiothoracic Surgery", 3, "RM 302", "Cardiothoracic Surgery"),
    ("RM 303 · Vascular Surgery", 3, "RM 303", "Vascular Surgery"),
    ("RM 304 · Neurosurgeon", 3, "RM 304", "Neurosurgeon"),
    ("RM 305 · Orthopedic Surgery", 3, "RM 305", "Orthopedic Surgery"),
    ("RM 306 · Surgical Oncologist", 3, "RM 306", "Surgical Oncologist"),
    ("RM 307 · Transplant Surgery", 3, "RM 307", "Transplant Surgery"),
    ("RM 308 · Urologist", 3, "RM 308", "Urologist"),
    ("RM 309 · Otolaryngologist", 3, "RM 309", "Otolaryngologist"),
    ("RM 310 · Ophthalmologist", 3, "RM 310", "Ophthalmologist"),
    ("RM 311 · Plastic Surgery", 3, "RM 311", "Plastic Surgery"),
    ("RM 312 · Colorectal Surgery", 3, "RM 312", "Colorectal Surgery"),
    ("RM 313 · Bariatric Surgery", 3, "RM 313", "Bariatric Surgery"),
    ("RM 314 · Dental & Maxillofacial Surgery", 3, "RM 314", "Dental & Maxillofacial Surgery"),
    # Floor 4 — Women's, Children's & Diagnostics (11 suites)
    ("RM 401 · OB / Gynecology", 4, "RM 401", "OB / Gynecology"),
    ("RM 402 · Maternal-Fetal Medicine", 4, "RM 402", "Maternal-Fetal Medicine"),
    ("RM 403 · Reproductive Endocrinologist", 4, "RM 403", "Reproductive Endocrinologist"),
    ("RM 404 · Pediatrician", 4, "RM 404", "Pediatrician"),
    ("RM 405 · Neonatologist", 4, "RM 405", "Neonatologist"),
    ("RM 406 · Pediatric Subspecialist", 4, "RM 406", "Pediatric Subspecialist"),
    ("RM 407 · Radiologist", 4, "RM 407", "Radiologist"),
    ("RM 408 · Interventional Radiologist", 4, "RM 408", "Interventional Radiologist"),
    ("RM 409 · Pathologist", 4, "RM 409", "Pathologist"),
    ("RM 410 · Nuclear Medicine", 4, "RM 410", "Nuclear Medicine"),
    ("RM 411 · Medical Geneticist", 4, "RM 411", "Medical Geneticist"),
    # Floor 5 — Primary, Critical Care & Rehab (12 suites)
    ("RM 501 · Internal Medicine", 5, "RM 501", "Internal Medicine"),
    ("RM 502 · Hospitalist", 5, "RM 502", "Hospitalist"),
    ("RM 503 · Family Medicine", 5, "RM 503", "Family Medicine"),
    ("RM 504 · Geriatrician", 5, "RM 504", "Geriatrician"),
    ("RM 505 · Emergency Medicine", 5, "RM 505", "Emergency Medicine"),
    ("RM 506 · Intensivist", 5, "RM 506", "Intensivist"),
    ("RM 507 · Anesthesiologist", 5, "RM 507", "Anesthesiologist"),
    ("RM 508 · Pain Management", 5, "RM 508", "Pain Management"),
    ("RM 509 · Psychiatrist", 5, "RM 509", "Psychiatrist"),
    ("RM 510 · Physiatrist", 5, "RM 510", "Physiatrist"),
    ("RM 511 · Radiation Oncologist", 5, "RM 511", "Radiation Oncologist"),
    ("RM 512 · Palliative Care", 5, "RM 512", "Palliative Care"),
)

_SUITE_BY_CODE = {code.lower(): (name, floor, code, dept) for name, floor, code, dept in HOSPITAL_SUITE_SPECS}
_NAMED_FLOOR1_KEYS = tuple(item[0] for item in _ROOM_PROFILE_HINTS)


def _upper_profile_for_index(idx: int, dept: str, room_code: str, floor: int) -> dict[str, Any]:
    first = _UPPER_FIRST_NAMES[idx % len(_UPPER_FIRST_NAMES)]
    last = _UPPER_LAST_NAMES[(idx * 5 + floor) % len(_UPPER_LAST_NAMES)]
    base = PROFESSIONAL_DOCTORS[idx % len(PROFESSIONAL_DOCTORS)]
    return {
        "slot": idx + 1,
        "display_name": f"Dr. {first} {last}",
        "designation": f"Consultant {dept}",
        "department": dept,
        "avatar_url": base.avatar_url,
        "experience_years": 7 + (idx * 3) % 16,
        "bio": f"Leads {dept} consultations and inpatient care in {room_code} on Floor {floor}.",
    }


def ensure_hospital_doctors(session: Any, *, force: bool = False) -> int:
    """Idempotently ensure all 62 hospital rooms/doctors exist without touching existing rows."""
    from sqlalchemy import text

    from app.models import Doctor

    existing = session.query(Doctor).all()
    if not force and existing:
        has_named = any(
            any(key in d.name.lower() for key in _NAMED_FLOOR1_KEYS) or d.name.lower().startswith("rm ")
            for d in existing
        )
        if not has_named and len(existing) < 3:
            return 0

    existing_lower = {d.name.strip().lower() for d in existing}
    to_add: list[Doctor] = []
    for room_name, _floor, room_code, _dept in HOSPITAL_SUITE_SPECS:
        norm = room_name.strip().lower()
        code_norm = room_code.lower()
        already = norm in existing_lower or any(code_norm in name for name in existing_lower)
        if already:
            continue
        to_add.append(Doctor(name=room_name, is_active=True))
        existing_lower.add(norm)

    if not to_add:
        return 0

    # Sync PostgreSQL serial/identity sequence in case rows were previously seeded with explicit IDs.
    bind = session.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        seq_name = session.execute(
            text("SELECT pg_get_serial_sequence('doctors', 'id')")
        ).scalar()
        if seq_name:
            session.execute(
                text("SELECT setval(:seq, COALESCE((SELECT MAX(id) FROM doctors), 1), true)"),
                {"seq": seq_name},
            )

    session.add_all(to_add)
    session.commit()
    return len(to_add)


def resolve_doctor_profile(doctor_id: int, raw_name: str) -> dict[str, Any]:
    """Resolve display name, designation, department, and avatar for a Doctor row."""
    cleaned = raw_name.strip()
    lower = cleaned.lower()

    # Check canonical upper-floor suites ("RM 201 · Cardiologist", etc.) first.
    for idx, (_suite_name, floor, room_code, dept) in enumerate(HOSPITAL_SUITE_SPECS):
        if floor >= 2 and room_code.lower() in lower:
            return _upper_profile_for_index(idx, dept, room_code, floor)

    # Give Dental Clinic (RM 109) its own unique doctor name instead of sharing Triage Bay's.
    if "dental" in lower or "dentistry" in lower:
        return {
            "slot": 9,
            "display_name": "Dr. Amara Boateng",
            "designation": "Dental & Oral Surgeon",
            "department": "Dentistry",
            "avatar_url": "/avatars/dr-arjun.svg",
            "experience_years": 10,
            "bio": "Treats acute dental pain, oral infections, and maxillofacial emergencies.",
        }

    for keyword, profile_idx, department, designation, bio in _ROOM_PROFILE_HINTS:
        if keyword in lower:
            matched = PROFESSIONAL_DOCTORS[profile_idx]
            data = asdict(matched)
            data["department"] = department
            data["designation"] = designation
            data["bio"] = bio
            data["display_name"] = matched.display_name
            return data

    matched = _BY_NAME_LOWER.get(lower)
    if matched is None:
        for profile in PROFESSIONAL_DOCTORS:
            if profile.display_name.lower() in lower or profile.department.lower() in lower:
                matched = profile
                break

    if matched is None:
        idx = (max(1, doctor_id) - 1) % len(PROFESSIONAL_DOCTORS)
        matched = PROFESSIONAL_DOCTORS[idx]
        # Preserve explicit custom doctor names (e.g. "Dr. Sarah Jenkins")
        is_generic = lower.startswith("doctor ") or lower.startswith("room ")
        display_name = matched.display_name if is_generic else cleaned
    else:
        display_name = matched.display_name

    data = asdict(matched)
    data["display_name"] = display_name
    return data


def resolve_user_avatar(role: str, doctor_id: int | None = None, username: str = "") -> str:
    """Return a deterministic local portrait URL for any staff user."""
    if role == "DOCTOR" or doctor_id is not None:
        idx = (max(1, doctor_id or 1) - 1) % len(PROFESSIONAL_DOCTORS)
        return PROFESSIONAL_DOCTORS[idx].avatar_url
    if role == "ADMIN":
        return "/avatars/staff-admin.svg"
    if role == "RECEPTIONIST":
        return "/avatars/staff-reception.svg"
    if role == "VIEWER":
        return "/avatars/staff-viewer.svg"
    # Fallback deterministic choice
    pool = ("/avatars/staff-admin.svg", "/avatars/staff-reception.svg", "/avatars/staff-viewer.svg")
    return pool[sum(ord(ch) for ch in username) % len(pool)]
