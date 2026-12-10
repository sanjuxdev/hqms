# Phase 7: Release, Documentation and Portfolio Assembly

**Goal:** a clean, demonstrable v1.0 and a finished portfolio.
**Prerequisite:** GATE 6 passed. **Sprint 4.**

## Tasks

1. **Fresh-clone test.** Clone the repo to a new folder, follow the README only, and confirm it runs. Fix any missing step.
2. **Final regression.** `pytest --cov=app`, `ruff check .`, run the full UAT again.
3. **Demo script** (`docs/DEMO.md`, 5 minutes):
   1. Open display, kiosk, console, dashboard in four windows.
   2. Register one patient of each level; show priority order.
   3. Call next with Doctor 1; display updates live.
   4. Show an invalid action producing a clear error.
   5. Generate 300 synthetic patients; show dashboard (emergency waits shortest).
   6. Show the test report and coverage.
4. **README polish:** description, screenshots, setup, test commands, architecture diagram, limitations.
5. **Known limitations** section: no authentication, single queue, SQLite write limits, in-process SSE, polling DB for snapshots.
6. **Freeze:** merge to `main`, `git tag v1.0`, export the project board and the commit log (`git log --oneline > docs/commit_log.txt`).
7. **Assemble the portfolio** using `portfolio/PORTFOLIO_GUIDE.md`; check each of the 12 items against its checklist.
8. **Final reflection** written last, using the real numbers from Phases 5-6.

## GATE 7 (release)

- [ ] Fresh clone runs with README steps only
- [ ] All tests green, coverage report saved
- [ ] UAT repeated and signed
- [ ] Demo rehearsed once end to end without edits
- [ ] All 12 portfolio items complete (tick list in the guide)
- [ ] `git tag v1.0`
