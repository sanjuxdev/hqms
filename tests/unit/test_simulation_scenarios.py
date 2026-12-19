"""Unit tests for deterministic seeded simulation scenarios."""

import random

import pytest

from app.enums import ScenarioName, TriageLevel
from app.services.simulation_scenarios import (
    SCENARIOS,
    StaffingChange,
    get_scenario,
)


def test_all_five_scenarios_registered() -> None:
    """All ScenarioName enum values map cleanly to scenario definitions."""
    assert set(SCENARIOS.keys()) == set(ScenarioName)
    for scenario_name in ScenarioName:
        resolved = get_scenario(scenario_name.value)
        assert resolved.name == scenario_name
        assert resolved.initial_doctors >= 2

    with pytest.raises(ValueError):
        get_scenario("unknown_scenario")


def test_scenario_sampling_is_deterministic_per_seed() -> None:
    """Identical seeds yield identical arrivals and service durations."""
    for scenario_name in ScenarioName:
        scenario = get_scenario(scenario_name)
        rng_a = random.Random(1234)
        rng_b = random.Random(1234)
        arrivals_a = [scenario.arrivals_at(minute, rng_a) for minute in range(1, 250)]
        arrivals_b = [scenario.arrivals_at(minute, rng_b) for minute in range(1, 250)]
        durations_a = [scenario.sample_service_minutes(rng_a, minute) for minute in range(1, 250)]
        durations_b = [scenario.sample_service_minutes(rng_b, minute) for minute in range(1, 250)]
        assert arrivals_a == arrivals_b
        assert durations_a == durations_b


def test_opd_day_parameters() -> None:
    """opd_day uses 3 doctors, no staffing changes, and steady 8..15 min service."""
    scenario = get_scenario(ScenarioName.OPD_DAY)
    assert scenario.initial_doctors == 3
    rng = random.Random(42)
    for minute in range(1, 121):
        assert scenario.staffing_events_at(minute) == []
        assert scenario.no_show_prob(minute) == 0.05
        duration = scenario.sample_service_minutes(rng, minute)
        assert 8 <= duration <= 15


def test_surge_emits_emergency_burst_in_window() -> None:
    """surge emits 1..2 Emergency arrivals per minute during minutes 21..30."""
    scenario = get_scenario(ScenarioName.SURGE)
    assert scenario.initial_doctors == 3
    rng = random.Random(99)
    for minute in range(21, 31):
        arrivals = scenario.arrivals_at(minute, rng)
        assert 1 <= len(arrivals) <= 2
        assert all(level == TriageLevel.EMERGENCY for level in arrivals)


def test_staffing_schedule_matches_shift_breaks() -> None:
    """staffing takes Doctors 2 and 3 off duty and returns them on schedule."""
    scenario = get_scenario(ScenarioName.STAFFING)
    assert scenario.initial_doctors == 3
    events = {
        minute: scenario.staffing_events_at(minute)
        for minute in range(1, 100)
        if scenario.staffing_events_at(minute)
    }
    assert events == {
        20: [StaffingChange(doctor_index=2, is_active=False)],
        35: [StaffingChange(doctor_index=3, is_active=False)],
        55: [StaffingChange(doctor_index=2, is_active=True)],
        70: [StaffingChange(doctor_index=3, is_active=True)],
    }


def test_no_show_aging_parameters_and_routine_bias() -> None:
    """no_show_aging uses 2 doctors, 40% no-show rate, and Routine-heavy arrivals."""
    scenario = get_scenario(ScenarioName.NO_SHOW_AGING)
    assert scenario.initial_doctors == 2
    assert scenario.no_show_prob(1) == 0.40
    assert scenario.no_show_prob(120) == 0.40

    rng = random.Random(7)
    arrivals = [level for minute in range(1, 301) for level in scenario.arrivals_at(minute, rng)]
    routine_share = sum(1 for level in arrivals if level == TriageLevel.ROUTINE) / len(arrivals)
    assert routine_share > 0.55


def test_full_day_covers_all_phases_in_sequence() -> None:
    """full_day sequences steady, surge, staffing breaks, no-show/aging, and wind-down."""
    scenario = get_scenario(ScenarioName.FULL_DAY)
    assert scenario.initial_doctors == 3
    rng = random.Random(42)

    # Surge window (41..50): exclusively 1..2 Emergency arrivals/min
    for minute in range(41, 51):
        arrivals = scenario.arrivals_at(minute, rng)
        assert 1 <= len(arrivals) <= 2
        assert all(level == TriageLevel.EMERGENCY for level in arrivals)

    # Staffing changes across shift break and high-utilization window
    assert scenario.staffing_events_at(81) == [StaffingChange(doctor_index=2, is_active=False)]
    assert scenario.staffing_events_at(95) == [StaffingChange(doctor_index=3, is_active=False)]
    assert scenario.staffing_events_at(115) == [StaffingChange(doctor_index=2, is_active=True)]
    assert scenario.staffing_events_at(130) == [StaffingChange(doctor_index=3, is_active=True)]
    assert scenario.staffing_events_at(131) == [StaffingChange(doctor_index=3, is_active=False)]
    assert scenario.staffing_events_at(201) == [StaffingChange(doctor_index=3, is_active=True)]

    # Elevated no-show rate during 131..220, normal elsewhere
    assert scenario.no_show_prob(40) == 0.05
    assert scenario.no_show_prob(150) == 0.35
    assert scenario.no_show_prob(225) == 0.05
