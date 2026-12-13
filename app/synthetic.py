"""Deterministic synthetic queue traffic for demos and automated tests."""

import random
from collections.abc import Callable
from datetime import datetime, timedelta

from sqlalchemy.orm import Session

from app.enums import Status, TriageLevel
from app.errors import QueueEmpty
from app.models import QueueEntry
from app.repositories import QueueRepository
from app.services.queue_service import QueueService

TRIAGE_WEIGHTS = (
    (TriageLevel.EMERGENCY, 0.10),
    (TriageLevel.URGENT, 0.35),
    (TriageLevel.ROUTINE, 0.55),
)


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
    now = [clock()]
    service = QueueService(session, clock=lambda: now[0])
    repo = QueueRepository(session)
    configured = repo.list_doctors()
    while len(configured) < doctors:
        configured.append(repo.add_doctor(f"Demo Doctor {len(configured) + 1}"))
    session.commit()
    doctor_ids = [doctor.id for doctor in configured[:doctors]]
    busy_until: dict[int, tuple[datetime, int]] = {}
    entries: list[QueueEntry] = []

    def progress_to(moment: datetime) -> None:
        """Finish due visits and assign available doctors at the current time."""
        now[0] = moment
        for doctor_id, (finish_at, entry_id) in list(busy_until.items()):
            if finish_at <= moment:
                service.complete(entry_id)
                del busy_until[doctor_id]
        for doctor_id in doctor_ids:
            while doctor_id not in busy_until:
                try:
                    entry = service.call_next(doctor_id)
                except QueueEmpty:
                    break
                if rng.random() < 0.05:
                    service.no_show(entry.id)
                    continue
                service.start(entry.id)
                duration = rng.randint(5, 20)
                busy_until[doctor_id] = (moment + timedelta(minutes=duration), entry.id)

    for _index in range(count):
        progress_to(now[0])
        now[0] += timedelta(minutes=1)
        triage = rng.choices(
            [level for level, _weight in TRIAGE_WEIGHTS],
            weights=[weight for _level, weight in TRIAGE_WEIGHTS],
            k=1,
        )[0]
        entries.append(service.register(triage))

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
