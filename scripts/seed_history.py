"""Seed the configured HQMS database with realistic synthetic clinic history.

Usage:
    python scripts/seed_history.py --days 45 --visits 72

The script is additive and idempotent per day: days that already contain
queue entries are skipped. It only writes anonymous, synthetic records:
ticket codes, triage levels, generic avatar gender and timestamps. No patient
identifiers exist.
"""

from __future__ import annotations

import argparse
import random
import uuid
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.database import SessionLocal, init_db
from app.domain import effective_level
from app.models import (
    AppSetting,
    AuthEvent,
    Doctor,
    Patient,
    QueueEntry,
    QueueEvent,
    TicketCounter,
    User,
)
from app.services.auth_service import hash_password
from app.services.queue_service import utcnow

PREFIX = {1: "E", 2: "U", 3: "R"}
TRIAGE_WEIGHTS = ((1, 0.05), (2, 0.25), (3, 0.70))
GENDER_WEIGHTS = (("FEMALE", 0.48), ("MALE", 0.48), ("OTHER", 0.04))
SERVICE_MINUTES = {1: (12, 26), 2: (8, 19), 3: (5, 15)}
GRACE_MINUTES = 10
NO_SHOW_RATE = 0.04
CANCEL_RATE = 0.015
LOCAL_OPEN = time(8, 0)
LOCAL_CLOSE = time(18, 0)
ROOMS = (
    "OPD Room A",
    "OPD Room B",
    "Triage Bay",
    "Emergency Bay",
    "Fast Track",
    "OPD Room C",
    "Dressing Room",
    "Vaccination Desk",
)


def local_to_utc(value: datetime) -> datetime:
    """Convert a naive local clinic timestamp to naive UTC."""
    offset = datetime.now().astimezone().utcoffset() or timedelta(0)
    return value - offset


def sample_triage(rng: random.Random) -> int:
    """Pick a triage level with a routine-heavy clinic mix."""
    return rng.choices(
        [level for level, _ in TRIAGE_WEIGHTS],
        weights=[weight for _, weight in TRIAGE_WEIGHTS],
        k=1,
    )[0]


def sample_gender(rng: random.Random) -> str:
    """Pick a synthetic avatar gender for generic waiting-room characters."""
    return rng.choices(
        [gender for gender, _ in GENDER_WEIGHTS],
        weights=[weight for _, weight in GENDER_WEIGHTS],
        k=1,
    )[0]


def sample_arrival_minutes(rng: random.Random) -> int:
    """Pick an arrival minute inside an 08:00-18:00 day with two peaks."""
    if rng.random() < 0.68:
        return int(rng.triangular(0, 330, 95))
    return int(rng.triangular(300, 600, 420))


def ensure_rooms(session: Session) -> list[Doctor]:
    """Create or rename the synthetic consultation rooms."""
    rooms: list[Doctor] = []
    for index, name in enumerate(ROOMS, start=1):
        doctor = session.get(Doctor, index)
        if doctor is None:
            doctor = Doctor(id=index, name=name)
            session.add(doctor)
        else:
            doctor.name = name
            doctor.is_active = True
        rooms.append(doctor)
    session.flush()
    return rooms


def ensure_users(session: Session, rooms: list[Doctor]) -> None:
    """Add synthetic staff accounts linked to rooms for a complete directory."""
    demo_hash = hash_password(settings.demo_password)
    now = utcnow()
    extra = (
        ("doctor2", "DOCTOR", rooms[1].id),
        ("doctor3", "DOCTOR", rooms[2].id),
        ("reception2", "RECEPTIONIST", None),
        ("viewer2", "VIEWER", None),
    )
    for username, role, doctor_id in extra:
        if session.query(User.id).filter(User.username == username).first():
            continue
        session.add(
            User(
                id=str(uuid.uuid4()),
                username=username,
                email=f"{username}@hqms.local",
                password_hash=demo_hash,
                role=role,
                doctor_id=doctor_id,
                is_active=True,
                created_at=now,
            )
        )


def next_sequences(session: Session, day: date) -> dict[str, int]:
    """Return the highest existing sequence per prefix for a day."""
    rows = (
        session.query(QueueEntry.ticket_code)
        .filter(QueueEntry.arrival_day == day.isoformat())
        .all()
    )
    highest = defaultdict(int)
    for (code,) in rows:
        prefix, _, seq = code.partition("-")
        if prefix and seq.isdigit():
            highest[prefix] = max(highest[prefix], int(seq))
    return dict(highest)


def count_day_entries(session: Session, day: date) -> int:
    """Count queue entries already stored for one clinic day."""
    return (
        session.query(func.count(QueueEntry.id))
        .filter(QueueEntry.arrival_day == day.isoformat())
        .scalar()
        or 0
    )


def build_day(
    rng: random.Random,
    day: date,
    visits: int,
    rooms: list[Doctor],
    dispatch_until: datetime | None = None,
    arrivals_until: datetime | None = None,
    hard_end: datetime | None = None,
    start_sequences: dict[str, int] | None = None,
    aging_minutes: int = 60,
) -> tuple[list[Any], list[Any], dict[str, int], dict[str, Any]]:
    """Simulate one clinic day with a time-driven room loop.

    Only patients who have already arrived compete for a room, and waiting
    levels are promoted by the same aging rule the queue service uses. On a
    live day, arrivals after ``dispatch_until`` stay queued so the waiting
    room has a real, recent backlog at the snapshot time.
    """
    open_local = datetime.combine(day, LOCAL_OPEN)
    close_local = datetime.combine(day, LOCAL_CLOSE)
    end = dispatch_until or close_local
    arrivals = sorted(
        open_local + timedelta(minutes=sample_arrival_minutes(rng)) for _ in range(visits)
    )
    if arrivals_until is not None:
        arrivals = [moment for moment in arrivals if moment <= arrivals_until]
    elif dispatch_until is not None:
        arrivals = [moment for moment in arrivals if moment <= dispatch_until]

    staffed = rng.sample(rooms, k=min(len(rooms), rng.randint(3, 4)))
    free_at = {room.id: open_local for room in staffed}
    patients: list[Patient] = []
    entries: list[dict[str, Any]] = []
    counters: dict[str, int] = defaultdict(int, start_sequences or {})
    waiting: list[dict[str, Any]] = []
    stats = {"completed": 0, "no_show": 0, "cancelled": 0, "waiting": 0}

    for index, arrival in enumerate(arrivals):
        # Patients who arrive after the observed window are still queued, so
        # sample them from the walk-in mix: an emergency would already be in a
        # room at the snapshot instead of idling on the board.
        if dispatch_until is not None and arrival > dispatch_until:
            triage = rng.choices([2, 3], weights=[0.25, 0.75], k=1)[0]
        else:
            triage = sample_triage(rng)
        prefix = PREFIX[triage]
        counters[prefix] += 1
        patient_id = str(uuid.uuid4())
        gender = sample_gender(rng)
        patients.append(
            Patient(
                id=patient_id,
                triage_level=triage,
                created_at=local_to_utc(arrival),
            )
        )
        entry: dict[str, Any] = {
            "index": index,
            "patient_id": patient_id,
            "ticket_code": f"{prefix}-{counters[prefix]:03d}",
            "triage_level": triage,
            "patient_gender": gender,
            "arrived_at": arrival,
            "status": "WAITING",
        }
        entries.append(entry)
        if triage == 3 and rng.random() < CANCEL_RATE:
            left_at = arrival + timedelta(minutes=rng.randint(3, 25))
            entry.update(
                status="CANCELLED",
                events=[("CANCELLED", "WAITING", "CANCELLED", left_at)],
            )
            stats["cancelled"] += 1

    def start_service(room_id: int, at: datetime) -> bool:
        """Seat the next eligible patient, or stop when the day is over."""
        patient = min(
            waiting,
            key=lambda item: (
                effective_level(
                    item["triage_level"], item["arrived_at"], at, aging_minutes
                ),
                item["arrived_at"],
                item["index"],
            ),
        )
        waiting.remove(patient)
        called = max(patient["arrived_at"], at)
        if rng.random() < NO_SHOW_RATE:
            ended = called + timedelta(minutes=GRACE_MINUTES)
            if hard_end is not None and ended > hard_end:
                waiting.append(patient)
                return False
            free_at[room_id] = ended
            patient.update(
                status="NO_SHOW",
                doctor_id=room_id,
                called_at=called,
                events=[
                    ("CALLED", "WAITING", "CALLED", called),
                    ("NO_SHOW", "CALLED", "NO_SHOW", ended),
                ],
            )
            stats["no_show"] += 1
            return True
        started = called + timedelta(minutes=rng.randint(1, 3))
        low, high = SERVICE_MINUTES[patient["triage_level"]]
        completed = started + timedelta(minutes=rng.randint(low, high))
        if hard_end is not None and completed > hard_end:
            waiting.append(patient)
            return False
        free_at[room_id] = completed
        patient.update(
            status="COMPLETED",
            doctor_id=room_id,
            called_at=called,
            started_at=started,
            completed_at=completed,
            events=[
                ("CALLED", "WAITING", "CALLED", called),
                ("STARTED", "CALLED", "IN_SERVICE", started),
                ("COMPLETED", "IN_SERVICE", "COMPLETED", completed),
            ],
        )
        stats["completed"] += 1
        return True

    cursor = 0
    now = open_local
    while True:
        next_arrival = arrivals[cursor] if cursor < len(arrivals) else None
        room_id, free_time = min(free_at.items(), key=lambda item: item[1])
        if free_time <= now and waiting:
            if not start_service(room_id, now):
                break
            continue
        if free_time <= now and not waiting and next_arrival is None:
            break
        if free_time <= now:
            step = next_arrival
        elif next_arrival is not None and next_arrival < free_time:
            step = next_arrival
        else:
            step = free_time
        if step is None or step > end:
            break
        now = max(now, step)
        while cursor < len(arrivals) and arrivals[cursor] <= now:
            entry = entries[cursor]
            if entry["status"] == "WAITING":
                waiting.append(entry)
            cursor += 1

    # Anyone still queued at the observed end either remains waiting (live day)
    # or leaves without being seen once the clinic closes.
    for entry in waiting:
        if dispatch_until is not None:
            continue
        left_at = close_local + timedelta(minutes=rng.randint(0, 20))
        entry.update(
            status="CANCELLED",
            events=[("CANCELLED", "WAITING", "CANCELLED", left_at)],
        )
        stats["cancelled"] += 1

    for entry in entries:
        events = entry.get("events", [])
        if events and events[0][0] == "ARRIVED":
            entry["events"] = events
        else:
            entry["events"] = [("ARRIVED", None, "WAITING", entry["arrived_at"]), *events]
    stats["waiting"] = sum(1 for entry in entries if entry["status"] == "WAITING")
    return patients, entries, dict(counters), stats


def close_stale_waiting(session: Session, before_day: date) -> int:
    """Cancel leftover WAITING tickets from clinic days that are now history.

    A live-day snapshot intentionally leaves recent arrivals queued. Once that
    day has passed those tickets must not wait for days on the board, so each
    one is cancelled at the end of its own clinic day with an appended event.
    """
    stale = (
        session.query(QueueEntry)
        .filter(
            QueueEntry.status == "WAITING",
            QueueEntry.arrival_day < before_day.isoformat(),
        )
        .all()
    )
    for row in stale:
        day = date.fromisoformat(row.arrival_day)
        left_at = local_to_utc(
            datetime.combine(day, LOCAL_CLOSE) + timedelta(minutes=12)
        )
        row.status = "CANCELLED"
        session.add(
            QueueEvent(
                entry_id=row.id,
                event_type="CANCELLED",
                from_status="WAITING",
                to_status="CANCELLED",
                doctor_id=None,
                occurred_at=left_at,
            )
        )
    if stale:
        session.commit()
    return len(stale)


def persist_day(
    session: Session,
    day: date,
    patients: list[Patient],
    entries: list[dict[str, Any]],
    counters: dict[str, int],
) -> int:
    """Write one simulated day in a single transaction."""
    session.add_all(patients)
    objects: list[QueueEntry] = []
    for entry in entries:
        objects.append(
            QueueEntry(
                patient_id=entry["patient_id"],
                ticket_code=entry["ticket_code"],
                triage_level=entry["triage_level"],
                patient_gender=entry["patient_gender"],
                status=entry["status"],
                doctor_id=entry.get("doctor_id"),
                arrived_at=local_to_utc(entry["arrived_at"]),
                called_at=local_to_utc(entry["called_at"]) if entry.get("called_at") else None,
                started_at=local_to_utc(entry["started_at"]) if entry.get("started_at") else None,
                completed_at=(
                    local_to_utc(entry["completed_at"]) if entry.get("completed_at") else None
                ),
            )
        )
    session.add_all(objects)
    session.flush()

    for entry, row in zip(entries, objects, strict=True):
        for event_type, from_status, to_status, when in entry["events"]:
            session.add(
                QueueEvent(
                    entry_id=row.id,
                    event_type=event_type,
                    from_status=from_status,
                    to_status=to_status,
                    doctor_id=entry.get("doctor_id"),
                    occurred_at=local_to_utc(when),
                )
            )

    for prefix, count in counters.items():
        sequence = count
        counter = session.get(TicketCounter, (prefix, day))
        if counter is None:
            session.add(TicketCounter(prefix=prefix, day=day, last_value=sequence))
        else:
            counter.last_value = max(counter.last_value, sequence)
    session.commit()
    return len(objects)


def seed_auth_events(session: Session) -> None:
    """Add a month of synthetic sign-in audit events, one batch per missing day."""
    users = session.query(User).filter(User.role.in_(("ADMIN", "RECEPTIONIST", "VIEWER"))).all()
    if not users:
        return
    rng = random.Random(11)
    now = utcnow()
    for days_ago in range(30, 0, -1):
        start = (now - timedelta(days=days_ago)).replace(
            hour=0, minute=0, second=0, microsecond=0
        )
        end = start + timedelta(days=1)
        already = (
            session.query(AuthEvent.id)
            .filter(AuthEvent.occurred_at >= start, AuthEvent.occurred_at < end)
            .first()
        )
        if already:
            continue
        for user in rng.sample(users, k=min(len(users), rng.randint(1, 3))):
            occurred = start + timedelta(minutes=rng.randint(480, 1080))
            session.add(
                AuthEvent(
                    event_type="LOGIN_SUCCESS",
                    actor_user_id=user.id,
                    target_user_id=None,
                    detail="local",
                    occurred_at=occurred,
                )
            )


def put_setting(
    session: Session,
    key: str,
    value: Any,
    *,
    actor_id: str | None,
    overwrite: bool,
) -> None:
    """Insert or update one JSON setting without touching untouched keys."""
    now = utcnow()
    record = session.get(AppSetting, key)
    if record is None:
        session.add(
            AppSetting(key=key, value=value, updated_at=now, updated_by=actor_id)
        )
    elif overwrite:
        record.value = value
        record.updated_at = now
        record.updated_by = actor_id


def seed_settings(session: Session) -> None:
    """Install a clinic identity and display copy once, leaving later edits alone."""
    admin = (
        session.query(User)
        .filter(User.role == "ADMIN")
        .order_by(User.created_at)
        .first()
    )
    actor_id = admin.id if admin else None
    for key, value in (
        ("clinic_name", "Central Community Hospital"),
        ("display_message", "Please have your ticket ready. Emergency cases are seen first."),
        ("display_chime", False),
    ):
        put_setting(session, key, value, actor_id=actor_id, overwrite=False)


def main() -> None:
    """Generate realistic synthetic history in the configured database."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--days", type=int, default=45)
    parser.add_argument("--visits", type=int, default=72)
    parser.add_argument("--seed", type=int, default=17)
    args = parser.parse_args()
    if args.days < 1 or args.visits < 1:
        parser.error("--days and --visits must be positive")

    init_db()
    today = date.today()
    total_entries = 0
    total_days = 0
    with SessionLocal() as session:
        rooms = ensure_rooms(session)
        ensure_users(session, rooms)
        stale = close_stale_waiting(session, today)
        if stale:
            print(f"Closed {stale} stale waiting tickets from earlier clinic days.")
        for offset in range(args.days, -1, -1):
            day = today - timedelta(days=offset)
            if day.weekday() == 6:
                continue
            existing = count_day_entries(session, day)
            if existing > 0 and (day != today or existing > 5):
                continue
            rng = random.Random(f"{args.seed}:{day.isoformat()}")
            visits = max(10, int(rng.gauss(args.visits, 9)))
            cutoff = None
            arrivals_until = None
            hard_end = None
            if day == today:
                # Snapshot the live day 40 minutes behind the clock: arrivals in
                # the last 30 minutes stay queued, so the board shows a genuine,
                # recent backlog and no timestamp lands in the future.
                cutoff = datetime.now() - timedelta(minutes=40)
                arrivals_until = datetime.now() - timedelta(minutes=10)
                hard_end = datetime.now()
                if cutoff < datetime.combine(today, LOCAL_OPEN):
                    continue
            start_sequences = next_sequences(session, day)
            patients, entries, counters, stats = build_day(
                rng,
                day,
                visits,
                rooms,
                dispatch_until=cutoff,
                arrivals_until=arrivals_until,
                hard_end=hard_end,
                start_sequences=start_sequences,
                aging_minutes=settings.aging_minutes,
            )
            written = persist_day(session, day, patients, entries, counters)
            total_entries += written
            total_days += 1
            print(
                f"{day}  entries={written:3d}  completed={stats['completed']:3d}  "
                f"no-show={stats['no_show']:2d}  cancelled={stats['cancelled']:2d}  "
                f"waiting={stats['waiting']:2d}"
            )
        seed_auth_events(session)
        seed_settings(session)
        put_setting(
            session,
            "hqms.seeded",
            {"days": total_days, "entries": total_entries, "seed": args.seed},
            actor_id=None,
            overwrite=True,
        )
        session.commit()

    print(f"\nSeeded {total_entries} entries across {total_days} clinic days.")


if __name__ == "__main__":
    main()
