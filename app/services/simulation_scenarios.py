"""Deterministic seeded scenario definitions for the HQMS simulation engine."""

import random
from dataclasses import dataclass
from typing import Protocol

from app.enums import ScenarioName, TriageLevel
from app.synthetic import DEFAULT_SERVICE_MIN_RANGE, TRIAGE_WEIGHTS, sample_triage

NO_SHOW_AGING_WEIGHTS: tuple[tuple[TriageLevel, float], ...] = (
    (TriageLevel.EMERGENCY, 0.05),
    (TriageLevel.URGENT, 0.25),
    (TriageLevel.ROUTINE, 0.70),
)


@dataclass(frozen=True)
class StaffingChange:
    """Scheduled duty-status change for a 1-based doctor index."""

    doctor_index: int
    is_active: bool


class ScenarioDefinition(Protocol):
    """Contract implemented by every deterministic simulation scenario."""

    name: ScenarioName
    initial_doctors: int

    def staffing_events_at(self, minute: int) -> list[StaffingChange]:
        """Return staffing transitions scheduled at elapsed tick `minute`."""

    def arrivals_at(self, minute: int, rng: random.Random) -> list[TriageLevel]:
        """Sample patient triage arrivals for elapsed tick `minute`."""

    def no_show_prob(self, minute: int) -> float:
        """Return probability that a called patient does not show up."""

    def sample_service_minutes(self, rng: random.Random, minute: int) -> int:
        """Sample service duration in minutes for a patient started near `minute`."""


@dataclass(frozen=True)
class _OpdDayScenario:
    name: ScenarioName = ScenarioName.OPD_DAY
    initial_doctors: int = 3
    arrival_prob: float = 0.25
    base_no_show_prob: float = 0.05
    service_min_range: tuple[int, int] = (8, 15)

    def staffing_events_at(self, minute: int) -> list[StaffingChange]:
        return []

    def arrivals_at(self, minute: int, rng: random.Random) -> list[TriageLevel]:
        if rng.random() < self.arrival_prob:
            return [sample_triage(rng, TRIAGE_WEIGHTS)]
        return []

    def no_show_prob(self, minute: int) -> float:
        return self.base_no_show_prob

    def sample_service_minutes(self, rng: random.Random, minute: int) -> int:
        return rng.randint(*self.service_min_range)


@dataclass(frozen=True)
class _SurgeScenario:
    name: ScenarioName = ScenarioName.SURGE
    initial_doctors: int = 3
    normal_arrival_prob: float = 0.25
    surge_start: int = 21
    surge_end: int = 30
    base_no_show_prob: float = 0.05
    service_min_range: tuple[int, int] = (8, 15)

    def staffing_events_at(self, minute: int) -> list[StaffingChange]:
        return []

    def arrivals_at(self, minute: int, rng: random.Random) -> list[TriageLevel]:
        if self.surge_start <= minute <= self.surge_end:
            count = rng.randint(1, 2)
            return [TriageLevel.EMERGENCY] * count
        if rng.random() < self.normal_arrival_prob:
            return [sample_triage(rng, TRIAGE_WEIGHTS)]
        return []

    def no_show_prob(self, minute: int) -> float:
        return self.base_no_show_prob

    def sample_service_minutes(self, rng: random.Random, minute: int) -> int:
        return rng.randint(*self.service_min_range)


@dataclass(frozen=True)
class _StaffingScenario:
    name: ScenarioName = ScenarioName.STAFFING
    initial_doctors: int = 3
    arrival_prob: float = 0.30
    base_no_show_prob: float = 0.05
    service_min_range: tuple[int, int] = (10, 18)

    def staffing_events_at(self, minute: int) -> list[StaffingChange]:
        schedule = {
            20: [StaffingChange(doctor_index=2, is_active=False)],
            35: [StaffingChange(doctor_index=3, is_active=False)],
            55: [StaffingChange(doctor_index=2, is_active=True)],
            70: [StaffingChange(doctor_index=3, is_active=True)],
        }
        return schedule.get(minute, [])

    def arrivals_at(self, minute: int, rng: random.Random) -> list[TriageLevel]:
        if rng.random() < self.arrival_prob:
            return [sample_triage(rng, TRIAGE_WEIGHTS)]
        return []

    def no_show_prob(self, minute: int) -> float:
        return self.base_no_show_prob

    def sample_service_minutes(self, rng: random.Random, minute: int) -> int:
        return rng.randint(*self.service_min_range)


@dataclass(frozen=True)
class _NoShowAgingScenario:
    name: ScenarioName = ScenarioName.NO_SHOW_AGING
    initial_doctors: int = 2
    high_arrival_until: int = 80
    high_arrival_prob: float = 0.45
    late_arrival_prob: float = 0.30
    base_no_show_prob: float = 0.40
    service_min_range: tuple[int, int] = (10, 18)

    def staffing_events_at(self, minute: int) -> list[StaffingChange]:
        return []

    def arrivals_at(self, minute: int, rng: random.Random) -> list[TriageLevel]:
        prob = (
            self.high_arrival_prob if minute <= self.high_arrival_until else self.late_arrival_prob
        )
        if rng.random() < prob:
            return [sample_triage(rng, NO_SHOW_AGING_WEIGHTS)]
        return []

    def no_show_prob(self, minute: int) -> float:
        return self.base_no_show_prob

    def sample_service_minutes(self, rng: random.Random, minute: int) -> int:
        return rng.randint(*self.service_min_range)


@dataclass(frozen=True)
class _FullDayScenario:
    name: ScenarioName = ScenarioName.FULL_DAY
    initial_doctors: int = 3
    default_service_min_range: tuple[int, int] = DEFAULT_SERVICE_MIN_RANGE

    def staffing_events_at(self, minute: int) -> list[StaffingChange]:
        schedule = {
            81: [StaffingChange(doctor_index=2, is_active=False)],
            95: [StaffingChange(doctor_index=3, is_active=False)],
            115: [StaffingChange(doctor_index=2, is_active=True)],
            130: [StaffingChange(doctor_index=3, is_active=True)],
            131: [StaffingChange(doctor_index=3, is_active=False)],
            201: [StaffingChange(doctor_index=3, is_active=True)],
        }
        return schedule.get(minute, [])

    def arrivals_at(self, minute: int, rng: random.Random) -> list[TriageLevel]:
        if 41 <= minute <= 50:
            count = rng.randint(1, 2)
            return [TriageLevel.EMERGENCY] * count
        if minute <= 40 or 51 <= minute <= 80:
            if rng.random() < 0.25:
                return [sample_triage(rng, TRIAGE_WEIGHTS)]
            return []
        if 81 <= minute <= 130:
            if rng.random() < 0.30:
                return [sample_triage(rng, TRIAGE_WEIGHTS)]
            return []
        if 131 <= minute <= 220:
            if rng.random() < 0.40:
                return [sample_triage(rng, NO_SHOW_AGING_WEIGHTS)]
            return []
        if rng.random() < 0.20:
            return [sample_triage(rng, TRIAGE_WEIGHTS)]
        return []

    def no_show_prob(self, minute: int) -> float:
        if 131 <= minute <= 220:
            return 0.35
        return 0.05

    def sample_service_minutes(self, rng: random.Random, minute: int) -> int:
        if 81 <= minute <= 220:
            return rng.randint(10, 16)
        if minute >= 1:
            return rng.randint(8, 14)
        return rng.randint(*self.default_service_min_range)


SCENARIOS: dict[ScenarioName, ScenarioDefinition] = {
    ScenarioName.OPD_DAY: _OpdDayScenario(),
    ScenarioName.SURGE: _SurgeScenario(),
    ScenarioName.STAFFING: _StaffingScenario(),
    ScenarioName.NO_SHOW_AGING: _NoShowAgingScenario(),
    ScenarioName.FULL_DAY: _FullDayScenario(),
}


def get_scenario(scenario: ScenarioName | str) -> ScenarioDefinition:
    """Resolve a scenario enum or name string to its deterministic definition."""
    key = ScenarioName(scenario)
    return SCENARIOS[key]
