# 1. Process Model Comparison

## Weighted Comparison Matrix

| Criterion (weight) | Waterfall | V-Model | Spiral | Scrum | Kanban |
|---|---|---|---|---|---|
| Requirements may be refined (5) | 1 | 2 | 4 | 5 | 4 |
| Small team, short timeline (4) | 2 | 2 | 2 | 5 | 4 |
| Strong testing emphasis (5) | 2 | 5 | 3 | 4 | 3 |
| Early working software (4) | 1 | 1 | 3 | 5 | 4 |
| Risk handling (4) | 1 | 2 | 5 | 3 | 2 |
| Documentation fits coursework (3) | 5 | 5 | 3 | 3 | 2 |
| **Weighted total (max 125)** | 46 | 70 | 84 | 106 | 81 |

## Analysis

**Waterfall (46/125):** Sequential phases with gate sign-offs. Strengths: comprehensive documentation, clear milestones. Weaknesses: no working software until late; requirements locked too early. Does not fit this project because triage rules and display behavior evolved after early UAT feedback.

**V-Model (70/125):** Each development phase has a corresponding test phase. Strengths: strong test discipline, traceability. Weaknesses: still sequential; late working software. Partial fit — the project adopted V-model style test gates at each phase end.

**Spiral (84/125):** Iterative risk-driven cycles. Strengths: explicit risk handling, prototyping. Weaknesses: complex to manage for a 4-week solo project; overkill for known requirements.

**Scrum (106/125):** Time-boxed sprints with shippable increments each sprint. Strengths: early and continuous working software, adapts to changing requirements, team velocity visible. Weaknesses: less documentation by default. Best fit because the project has evolving requirements, needs working software each week, and benefits from clear sprint goals.

**Kanban (81/125):** Continuous flow with WIP limits. Strengths: flexible, visual. Weaknesses: no natural review rhythm; harder to demo progress in a coursework context.

## Final Choice

**Scrum with V-model style test gates (hybrid).**

Four one-week sprints:
- Sprint 1: Phases 0–1 (scaffold + data layer)
- Sprint 2: Phases 2–3 (queue service + API)
- Sprint 3: Phases 4–5 (frontend + analytics)
- Sprint 4: Phases 6–7 (hardening + release)

Each phase ends with a test gate: all tests must pass, coverage thresholds met, `ruff` clean, documentation updated. This combines Scrum's sprint rhythm and working-software focus with the V-model's test discipline — essential for patient-safety logic.

**Limitation of this choice:** Scrum is optimized for teams. A solo developer gains less from standups and sprint retrospectives, but the time-boxing and gate discipline still provided structure.
