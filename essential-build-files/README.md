# Hospital Queue Management System (HQMS)

Software Engineering Portfolio mini project. A layered monolith that manages patient queues by triage priority, records every state change in an append-only event log, and turns that log into wait-time analytics.

**Stack:** Python 3.11+, FastAPI, SQLAlchemy 2.x, SQLite (PostgreSQL optional), pandas, vanilla HTML/JS + Chart.js, pytest.

## How to use this pack

1. Read `docs/ARCHITECTURE.md` and `docs/REQUIREMENTS.md` once.
2. Work through `phases/PHASE_0` to `PHASE_7` **in order**.
3. Each phase ends with a **GATE**. Do not start the next phase until every gate item passes. Then tag git: `git tag phase-N-pass`.
4. Collect evidence for the portfolio as you go (`portfolio/PORTFOLIO_GUIDE.md` says which phase produces what).
5. If you use ChatGPT/Codex/Claude to write code, put `AGENTS.md` in the repo root and use `docs/PROMPTS.md`.

## Assumed schedule (change if your deadline differs)

| Sprint | Duration | Phases |
|---|---|---|
| Sprint 1 | Week 1 | Phase 0, Phase 1 |
| Sprint 2 | Week 2 | Phase 2, Phase 3 |
| Sprint 3 | Week 3 | Phase 4, Phase 5 |
| Sprint 4 | Week 4 | Phase 6, Phase 7 |

## File map

```
README.md
AGENTS.md                      rules for AI coding assistants
docs/REQUIREMENTS.md           FR/NFR with IDs used by tests
docs/ARCHITECTURE.md           layers, folder structure, design decisions
docs/DATA_MODEL.md             tables, ERD, state machine
docs/API_SPEC.md               every endpoint
docs/TESTING_STRATEGY.md       test pyramid, gate rules, traceability
docs/PROMPTS.md                copy-paste prompts per phase
phases/PHASE_0_SETUP.md ... PHASE_7_RELEASE.md
portfolio/PORTFOLIO_GUIDE.md   all 12 portfolio items with starting content
```

## Quick start (after Phase 0)

```bash
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
pytest -q
uvicorn app.main:app --reload
# open http://127.0.0.1:8000/docs
```
