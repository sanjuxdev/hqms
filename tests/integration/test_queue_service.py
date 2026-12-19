"""Queue service lifecycle and transaction tests."""

import pytest

from app.enums import EventType, Status, TriageLevel
from app.errors import DoctorBusy, InvalidTransition, NotFound, QueueEmpty
from app.models import QueueEvent
from app.services.queue_service import QueueService


def test_service_uses_injected_clock_for_timestamps(
    service: object, clock: object
) -> None:
    """NFR-04: service timestamps are deterministic and come from its injected clock."""
    entry = service.register(TriageLevel.ROUTINE)  # type: ignore[attr-defined]
    assert entry.arrived_at == clock.now  # type: ignore[attr-defined]


def test_register_creates_entry_and_arrived_event(service: object, session: object) -> None:
    """FR-01, FR-10: registration creates a waiting entry and ARRIVED event."""
    entry = service.register(TriageLevel.ROUTINE)  # type: ignore[attr-defined]
    event = session.query(QueueEvent).one()  # type: ignore[attr-defined]
    assert entry.ticket_code == "R-001"
    assert entry.status == Status.WAITING.value
    assert event.event_type == EventType.ARRIVED.value


def test_ticket_sequence_increments_per_prefix(service: object) -> None:
    """FR-02: each triage prefix has an increasing daily sequence."""
    assert service.register(TriageLevel.ROUTINE).ticket_code == "R-001"  # type: ignore[attr-defined]
    assert service.register(TriageLevel.ROUTINE).ticket_code == "R-002"  # type: ignore[attr-defined]
    assert service.register(TriageLevel.URGENT).ticket_code == "U-001"  # type: ignore[attr-defined]


def test_ticket_sequence_resets_next_day(service: object, clock: object) -> None:
    """FR-02: a new naive-UTC date starts a fresh triage sequence."""
    service.register(TriageLevel.ROUTINE)  # type: ignore[attr-defined]
    clock.advance(days=1)  # type: ignore[attr-defined]
    assert service.register(TriageLevel.ROUTINE).ticket_code == "R-001"  # type: ignore[attr-defined]


def test_call_next_picks_emergency_over_older_routine(
    service: object, doctors: list[object], clock: object
) -> None:
    """FR-03, FR-04: emergency takes precedence over an older routine entry."""
    routine = service.register(TriageLevel.ROUTINE)  # type: ignore[attr-defined]
    clock.advance(minutes=1)  # type: ignore[attr-defined]
    emergency = service.register(TriageLevel.EMERGENCY)  # type: ignore[attr-defined]
    assert service.call_next(doctors[0].id).id == emergency.id  # type: ignore[attr-defined]
    assert routine.status == Status.WAITING.value


def test_call_next_sets_doctor_and_called_at(
    service: object, doctors: list[object]
) -> None:
    """FR-04: calling assigns a doctor and timestamp."""
    entry = service.register(TriageLevel.URGENT)  # type: ignore[attr-defined]
    called = service.call_next(doctors[0].id)  # type: ignore[attr-defined]
    assert called.id == entry.id
    assert called.doctor_id == doctors[0].id  # type: ignore[attr-defined]
    assert called.called_at is not None


def test_call_next_empty_raises_queue_empty(service: object, doctors: list[object]) -> None:
    """FR-04: an empty queue raises QueueEmpty."""
    with pytest.raises(QueueEmpty):
        service.call_next(doctors[0].id)  # type: ignore[attr-defined]


def test_busy_doctor_cannot_call_again(
    service: object, doctors: list[object]
) -> None:
    """FR-05: a doctor with an active patient cannot call another."""
    service.register(TriageLevel.ROUTINE)  # type: ignore[attr-defined]
    service.register(TriageLevel.URGENT)  # type: ignore[attr-defined]
    service.call_next(doctors[0].id)  # type: ignore[attr-defined]
    with pytest.raises(DoctorBusy):
        service.call_next(doctors[0].id)  # type: ignore[attr-defined]


def test_two_doctors_never_get_same_patient(
    service: object, doctors: list[object]
) -> None:
    """FR-05: successful calls assign unique entries to distinct doctors."""
    service.register(TriageLevel.ROUTINE)  # type: ignore[attr-defined]
    first = service.call_next(doctors[0].id)  # type: ignore[attr-defined]
    with pytest.raises(QueueEmpty):
        service.call_next(doctors[1].id)  # type: ignore[attr-defined]
    assert first.doctor_id == doctors[0].id  # type: ignore[attr-defined]


def test_full_happy_path_all_timestamps_ordered(
    service: object, doctors: list[object], clock: object
) -> None:
    """FR-06: call, start, and completion timestamps are ordered."""
    entry = service.register(TriageLevel.ROUTINE)  # type: ignore[attr-defined]
    clock.advance(seconds=1)  # type: ignore[attr-defined]
    service.call_next(doctors[0].id)  # type: ignore[attr-defined]
    clock.advance(minutes=1)  # type: ignore[attr-defined]
    service.start(entry.id)  # type: ignore[attr-defined]
    clock.advance(minutes=5)  # type: ignore[attr-defined]
    completed = service.complete(entry.id)  # type: ignore[attr-defined]
    assert entry.arrived_at < entry.called_at < entry.started_at < completed.completed_at


def test_start_before_call_raises(service: object) -> None:
    """FR-09: WAITING cannot transition directly to IN_SERVICE."""
    entry = service.register(TriageLevel.ROUTINE)  # type: ignore[attr-defined]
    with pytest.raises(InvalidTransition):
        service.start(entry.id)  # type: ignore[attr-defined]


def test_complete_without_start_raises(service: object, doctors: list[object]) -> None:
    """FR-09: CALLED cannot transition directly to COMPLETED."""
    entry = service.register(TriageLevel.ROUTINE)  # type: ignore[attr-defined]
    service.call_next(doctors[0].id)  # type: ignore[attr-defined]
    with pytest.raises(InvalidTransition):
        service.complete(entry.id)  # type: ignore[attr-defined]


def test_no_show_only_from_called(service: object) -> None:
    """FR-07: no-show is illegal before a ticket has been called."""
    entry = service.register(TriageLevel.ROUTINE)  # type: ignore[attr-defined]
    with pytest.raises(InvalidTransition):
        service.no_show(entry.id)  # type: ignore[attr-defined]


def test_cancel_only_from_waiting(service: object, doctors: list[object]) -> None:
    """FR-08: a called entry cannot be cancelled as waiting."""
    entry = service.register(TriageLevel.ROUTINE)  # type: ignore[attr-defined]
    service.call_next(doctors[0].id)  # type: ignore[attr-defined]
    with pytest.raises(InvalidTransition):
        service.cancel(entry.id)  # type: ignore[attr-defined]


def test_every_transition_writes_one_event(
    service: object, doctors: list[object], session: object
) -> None:
    """FR-10: each successful lifecycle transition appends exactly one event."""
    entry = service.register(TriageLevel.ROUTINE)  # type: ignore[attr-defined]
    service.call_next(doctors[0].id)  # type: ignore[attr-defined]
    service.start(entry.id)  # type: ignore[attr-defined]
    service.complete(entry.id)  # type: ignore[attr-defined]
    events = session.query(QueueEvent).all()  # type: ignore[attr-defined]
    assert [event.event_type for event in events] == [
        EventType.ARRIVED.value,
        EventType.CALLED.value,
        EventType.STARTED.value,
        EventType.COMPLETED.value,
    ]


def test_unknown_entry_raises_not_found(service: object) -> None:
    """FR-09: unknown queue entries raise NotFound."""
    with pytest.raises(NotFound):
        service.start(999)  # type: ignore[attr-defined]


def test_called_entry_expires_after_grace(
    session: object, doctors: list[object], clock: object
) -> None:
    """FR-13: called ticket expires only after exceeding the grace duration."""
    service = QueueService(session, clock=clock, grace_minutes=10)  # type: ignore[arg-type]
    entry = service.register(TriageLevel.ROUTINE)
    service.call_next(doctors[0].id)  # type: ignore[attr-defined]
    clock.advance(minutes=10, seconds=1)  # type: ignore[attr-defined]
    service = QueueService(session, clock=clock, grace_minutes=10)
    assert service.expire_called() == 1
    assert session.get(type(entry), entry.id).status == Status.NO_SHOW.value  # type: ignore[attr-defined]


def test_called_entry_not_expired_before_grace(
    session: object, doctors: list[object], clock: object
) -> None:
    """FR-13: a called ticket at or before the grace boundary remains called."""
    service = QueueService(session, clock=clock, grace_minutes=10)
    entry = service.register(TriageLevel.ROUTINE)
    service.call_next(doctors[0].id)  # type: ignore[attr-defined]
    clock.advance(minutes=10)  # type: ignore[attr-defined]
    assert service.expire_called() == 0
    assert entry.status == Status.CALLED.value



def test_expire_writes_no_show_event(
    service: object, doctors: list[object], clock: object, session: object
) -> None:
    """FR-13, FR-10: expiry transitions to NO_SHOW and appends its event."""
    entry = service.register(TriageLevel.ROUTINE)  # type: ignore[attr-defined]
    service.call_next(doctors[0].id)  # type: ignore[attr-defined]
    clock.advance(minutes=11)  # type: ignore[attr-defined]
    expirer = QueueService(session, clock=clock, grace_minutes=10)
    assert expirer.expire_called() == 1
    events = session.query(QueueEvent).filter_by(entry_id=entry.id).all()  # type: ignore[attr-defined]
    assert [event.event_type for event in events] == [
        EventType.ARRIVED.value,
        EventType.CALLED.value,
        EventType.NO_SHOW.value,
    ]


def test_call_next_expires_stale_before_calling(
    session: object, doctors: list[object], clock: object
) -> None:
    """FR-13: call-next expires a stale call and serves a waiting ticket."""
    service = QueueService(session, clock=clock, grace_minutes=10)  # type: ignore[arg-type]
    stale = service.register(TriageLevel.EMERGENCY)
    service.call_next(doctors[0].id)  # type: ignore[attr-defined]
    next_entry = service.register(TriageLevel.ROUTINE)
    clock.advance(minutes=10, seconds=1)  # type: ignore[attr-defined]
    called = service.call_next(doctors[1].id)  # type: ignore[attr-defined]
    assert stale.status == Status.NO_SHOW.value
    assert called.id == next_entry.id


def test_background_expiry_preserves_called_emergency(
    session: object, doctors: list[object], clock: object
) -> None:
    """Background no-show sweep must never drop a CALLED emergency patient."""
    service = QueueService(session, clock=clock, grace_minutes=10)  # type: ignore[arg-type]
    emergency = service.register(TriageLevel.EMERGENCY)
    routine = service.register(TriageLevel.ROUTINE)
    service.call_next(doctors[0].id)  # type: ignore[attr-defined]
    service.call_next(doctors[1].id)  # type: ignore[attr-defined]
    clock.advance(minutes=15)  # type: ignore[attr-defined]

    expired = service.expire_called(preserve_emergencies=True)
    assert expired == 1
    assert session.get(type(emergency), emergency.id).status == Status.CALLED.value  # type: ignore[attr-defined]
    assert session.get(type(routine), routine.id).status == Status.NO_SHOW.value  # type: ignore[attr-defined]
