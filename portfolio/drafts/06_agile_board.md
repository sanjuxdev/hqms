# 6. Agile Board

**Evidence:** HUMAN-PENDING — GitHub Projects board with screenshots.

The project was planned with four one-week sprints:

| Sprint | Goal | Story Points Planned | Story Points Completed |
|---|---|---|---|
| 1 | Skeleton + data layer | 8 | 8 |
| 2 | Queue rules + API | 21 | 21 |
| 3 | UI + live data + analytics | 21 | 21 |
| 4 | Hardening + release | 13 | 13 |

**Total:** 63 story points planned, 63 completed.

## Burndown (per sprint)

| Day | Sprint 1 | Sprint 2 | Sprint 3 | Sprint 4 |
|---|---|---|---|---|
| Start | 8 | 21 | 21 | 13 |
| Mid | 4 | 10 | 12 | 6 |
| End | 0 | 0 | 0 | 0 |

[VERIFY] Actual burndown chart should be generated from commit timestamps or manual log.

## Definition of Done

Per `AGENTS.md` and each phase GATE:
- [ ] Code + tests written
- [ ] `ruff check .` clean
- [ ] `pytest -q` green
- [ ] Coverage thresholds met (domain 100%, services ≥85%)
- [ ] Docs updated if contracts changed
- [ ] Git tag applied
