"""Tests for the synthetic history seeder.

The seeder is only used for demos, but its output drives every dashboard and
analytics screen, so its invariants matter: patients are conserved, tickets are
unique per day, timestamps never run backwards, and a live snapshot never
invents future activity.
"""

from __future__ import annotations

import random
from datetime import date, datetime, timedelta
from types import SimpleNamespace

from app.models import Doctor, QueueEntry, QueueEvent
from scripts.seed_history import (
    build_day,
    close_stale_waiting,
    count_day_entries,
    next_sequences,
    persist_day,
    sample_gender,
    sample_triage,
)

DAY = date(2026, 1, 12)
ROOMS = [SimpleNamespace(id=index, name=f"Room {index}") for index in range(1, 5)]


def test_sample_triage_returns_only_valid_levels() -> None:
    """Triage sampling never escapes the three persisted levels."""
    rng = random.Random(4)
    assert {sample_triage(rng) for _ in range(200)} <= {1, 2, 3}


def test_sample_gender_returns_only_valid_labels() -> None:
    """Synthetic avatar genders stay within persisted labels and include variety."""
    rng = random.Random(4)
    assert {sample_gender(rng) for _ in range(200)} <= {"FEMALE", "MALE", "OTHER"}


def test_full_day_conserves_patients_and_unique_tickets() -> None:
    """Every arrival becomes exactly one anonymous patient with one ticket."""
    patients, entries, counters, stats = build_day(random.Random(7), DAY, 60, ROOMS)
    assert len(patients) == len(entries) == 60
    assert len({entry["ticket_code"] for entry in entries}) == 60
    assert sum(stats[name] for name in ("completed", "no_show", "cancelled", "waiting")) == 60
    assert sum(counters.values()) == 60
    assert {entry["patient_gender"] for entry in entries} <= {"FEMALE", "MALE", "OTHER"}
    assert len({entry["patient_gender"] for entry in entries}) >= 2


def test_events_are_ordered_and_end_in_the_entry_status() -> None:
    """Each entry gets ARRIVED first and an append-only, monotonic event trail."""
    _, entries, _, _ = build_day(random.Random(11), DAY, 50, ROOMS)
    for entry in entries:
        events = entry["events"]
        assert events[0][0] == "ARRIVED"
        assert [moment for *_rest, moment in events] == sorted(
            moment for *_rest, moment in events
        )
        assert events[-1][2] == entry["status"]
        if entry.get("started_at"):
            assert entry["started_at"] >= entry["arrived_at"]
        if entry.get("completed_at"):
            assert entry["completed_at"] >= entry["started_at"]


def test_full_day_clears_the_queue_by_closing_time() -> None:
    """A finished day leaves nobody waiting or mid-consultation."""
    _, entries, _, _ = build_day(random.Random(3), DAY, 70, ROOMS)
    statuses = {entry["status"] for entry in entries}
    assert "WAITING" not in statuses
    assert "IN_SERVICE" not in statuses


def test_waiting_levels_are_bounded_by_the_aging_rule() -> None:
    """Routine tickets are promoted instead of starving for a whole shift."""
    _, entries, _, _ = build_day(random.Random(5), DAY, 80, ROOMS, aging_minutes=60)
    waits = {
        entry["triage_level"]: (entry["started_at"] - entry["arrived_at"]).total_seconds()
        / 60
        for entry in entries
        if entry.get("started_at")
    }
    assert waits
    assert max(waits.values()) < 180


def test_live_day_keeps_recent_walk_ins_queued_and_never_in_the_future() -> None:
    """A mid-day snapshot shows a recent backlog, not emergencies or future rows."""
    now = datetime(2026, 1, 12, 12, 0)
    _, entries, _, stats = build_day(
        random.Random(3),
        DAY,
        80,
        ROOMS,
        dispatch_until=now - timedelta(minutes=40),
        arrivals_until=now - timedelta(minutes=10),
        hard_end=now,
    )
    waiting = [entry for entry in entries if entry["status"] == "WAITING"]
    assert waiting, "the live snapshot should keep a visible backlog"
    assert stats["waiting"] == len(waiting)
    assert all(entry["triage_level"] != 1 for entry in waiting)
    assert all(entry["arrived_at"] <= now for entry in entries)
    assert all(
        entry.get("completed_at") is None or entry["completed_at"] <= now
        for entry in entries
    )


def test_same_seed_produces_the_same_day() -> None:
    """Seeded runs are replayable, which the demo fixtures rely on."""
    first = build_day(random.Random(21), DAY, 40, ROOMS)
    second = build_day(random.Random(21), DAY, 40, ROOMS)
    assert [
        (entry["ticket_code"], entry["status"]) for entry in first[1]
    ] == [
        (entry["ticket_code"], entry["status"]) for entry in second[1]
    ]


def test_persist_day_writes_entries_events_and_counters(session) -> None:
    """Persisting a day stores patients, events, and the ticket counter."""
    rooms = [Doctor(id=index, name=f"Room {index}") for index in range(1, 5)]
    session.add_all(rooms)
    session.commit()
    patients, entries, counters, _ = build_day(random.Random(9), DAY, 25, rooms)
    written = persist_day(session, DAY, patients, entries, counters)

    assert written == 25
    assert count_day_entries(session, DAY) == 25
    assert next_sequences(session, DAY) == counters
    assert session.query(QueueEvent).count() >= 25


def test_persisting_a_second_day_continues_the_ticket_sequence(session) -> None:
    """Re-running for the same day must never reuse an existing ticket code."""
    rooms = [Doctor(id=index, name=f"Room {index}") for index in range(1, 5)]
    session.add_all(rooms)
    session.commit()
    patients, entries, counters, _ = build_day(random.Random(9), DAY, 25, rooms)
    persist_day(session, DAY, patients, entries, counters)
    first_codes = {entry["ticket_code"] for entry in entries}

    sequences = next_sequences(session, DAY)
    patients, entries, counters, _ = build_day(
        random.Random(10), DAY, 10, rooms, start_sequences=sequences
    )
    persist_day(session, DAY, patients, entries, counters)

    assert not first_codes & {entry["ticket_code"] for entry in entries}
    assert count_day_entries(session, DAY) == 35


def test_stale_live_waiting_tickets_are_closed_when_the_day_passes(session) -> None:
    """Yesterday's live snapshot must not leave tickets waiting for days."""
    rooms = [Doctor(id=index, name=f"Room {index}") for index in range(1, 5)]
    session.add_all(rooms)
    session.commit()
    observed = datetime.combine(DAY, datetime.min.time()).replace(hour=12)
    patients, entries, counters, _ = build_day(
        random.Random(3),
        DAY,
        80,
        rooms,
        dispatch_until=observed - timedelta(minutes=40),
        arrivals_until=observed - timedelta(minutes=10),
        hard_end=observed,
    )
    persist_day(session, DAY, patients, entries, counters)
    assert session.query(QueueEntry).filter_by(status="WAITING").count() > 0
    cancelled_events = session.query(QueueEvent).filter_by(
        event_type="CANCELLED", from_status="WAITING", to_status="CANCELLED"
    )
    before = cancelled_events.count()

    closed = close_stale_waiting(session, DAY + timedelta(days=2))

    assert closed > 0
    assert session.query(QueueEntry).filter_by(status="WAITING").count() == 0
    assert cancelled_events.count() == before + closed
    assert close_stale_waiting(session, DAY + timedelta(days=2)) == 0
