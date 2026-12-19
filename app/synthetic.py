"""Deterministic synthetic queue traffic for demos and automated tests."""

import random
from collections.abc import Callable, Sequence
from datetime import datetime, timedelta

from sqlalchemy.orm import Session

from app.domain import pick_next
from app.enums import EventType, Status, TriageLevel
from app.models import QueueEntry
from app.repositories import QueueRepository
from app.services.queue_service import QueueService

TRIAGE_WEIGHTS = (
    (TriageLevel.EMERGENCY, 0.10),
    (TriageLevel.URGENT, 0.35),
    (TriageLevel.ROUTINE, 0.55),
)
DEFAULT_SERVICE_MIN_RANGE = (5, 20)


def sample_triage(
    rng: random.Random,
    weights: Sequence[tuple[TriageLevel, float]] = TRIAGE_WEIGHTS,
) -> TriageLevel:
    """Sample one triage level using the provided weighted distribution."""
    return rng.choices(
        [level for level, _weight in weights],
        weights=[weight for _level, weight in weights],
        k=1,
    )[0]


def generate(
    session: Session,
    clock: Callable[[], datetime],
    count: int,
    seed: int = 42,
    doctors: int = 2,
) -> list[QueueEntry]:
    """Create a seeded clinic day with staggered arrivals and doctor service flows."""
    if count < 0:
        raise ValueError("count must be non-negative")
    if doctors < 1:
        raise ValueError("doctors must be positive")
    if count == 0:
        return []

    rng = random.Random(seed)
    end_time = clock()
    now = [end_time - timedelta(minutes=21 * count)]
    service = QueueService(session, clock=lambda: now[0])
    repo = QueueRepository(session)
    free_doctors = [
        doctor
        for doctor in repo.list_doctors()
        if doctor.is_active and repo.doctor_active_entry(doctor.id) is None
    ]
    total_doctors = len(repo.list_doctors())
    while len(free_doctors) < doctors:
        total_doctors += 1
        free_doctors.append(repo.add_doctor(f"Demo Doctor {total_doctors}"))
    session.commit()
    doctor_ids = [doctor.id for doctor in free_doctors[:doctors]]
    busy_until: dict[int, tuple[datetime, int]] = {}
    own_waiting: list[QueueEntry] = []
    entries: list[QueueEntry] = []

    def progress_to(moment: datetime) -> None:
        """Finish due visits and assign available doctors to synthetic waiters."""
        now[0] = moment
        for doctor_id, (finish_at, entry_id) in list(busy_until.items()):
            if finish_at <= moment:
                service.complete(entry_id)
                del busy_until[doctor_id]
        for doctor_id in doctor_ids:
            while doctor_id not in busy_until:
                candidate = pick_next(own_waiting, now[0], service.aging_minutes)
                if candidate is None:
                    break
                own_waiting.remove(candidate)
                if not repo.claim(candidate.id, doctor_id, now[0]):
                    session.rollback()
                    break
                repo.add_event(
                    candidate.id,
                    EventType.CALLED,
                    Status.WAITING,
                    Status.CALLED,
                    doctor_id,
                    now[0],
                )
                session.commit()
                if rng.random() < 0.05:
                    service.no_show(candidate.id)
                    continue
                service.start(candidate.id)
                duration = rng.randint(*DEFAULT_SERVICE_MIN_RANGE)
                busy_until[doctor_id] = (moment + timedelta(minutes=duration), candidate.id)

    for _index in range(count):
        progress_to(now[0])
        now[0] += timedelta(minutes=1)
        triage = sample_triage(rng)
        entry = service.register(triage)
        own_waiting.append(entry)
        entries.append(entry)

    while busy_until:
        next_finish = min(finish_at for finish_at, _entry_id in busy_until.values())
        progress_to(next_finish)
    progress_to(now[0])
    for entry in entries:
        session.refresh(entry)
        if entry.status not in {
            Status.COMPLETED.value,
            Status.NO_SHOW.value,
        }:
            # A final queue should be empty after the deterministic simulation.
            raise RuntimeError("Synthetic clinic failed to finish all generated entries")
    return entries
