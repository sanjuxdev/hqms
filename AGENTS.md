# AGENTS.md: instructions for AI coding assistants

You are helping build the Hospital Queue Management System. Follow these rules on every task.

## Ground rules
1. Work on **one phase at a time**, as defined in `phases/PHASE_N_*.md`. Never implement work from a later phase.
2. **Tests first or alongside.** Every function you add gets a test. A phase is done only when its GATE section passes.
3. Run `ruff check .` and `pytest -q` before saying a task is finished. Show the output.
4. Do not change the data model or API contract without updating `docs/DATA_MODEL.md` / `docs/API_SPEC.md` in the same change.

## Architecture rules
- Layers: `api` -> `services` -> `repositories` -> `models`. Never import upward or skip a layer.
- `app/domain.py` (state machine, priority rule) is **pure Python**: no database, no FastAPI, no clock calls.
- Time comes from an injected `clock` callable. Never call `datetime.now()` inside business logic.
- `queue_events` is **append-only**. No update or delete code for it anywhere.
- State changes must go through `QueueService`. Routers never touch the ORM directly.
- All timestamps are stored as naive UTC.

## Privacy rules
- No real patient data, ever. No names, phone numbers or national IDs in the schema.
- Test and demo data come from `app/synthetic.py` only.

## Style
- Python 3.11+, type hints on all public functions, small functions, docstrings stating the business rule.
- Errors: raise domain exceptions (`InvalidTransition`, `QueueEmpty`, `DoctorBusy`, `NotFound`); the API layer maps them to HTTP codes.
- Commit messages: `phase-N: short description`.

## Definition of done for any task
- [ ] Code + tests written
- [ ] `ruff check .` clean
- [ ] `pytest -q` green
- [ ] Docs updated if contracts changed

## Frontend stack (upgrade phase)
- The staff/admin UI is a Vite + React + TypeScript + Tailwind SPA in `frontend/`.
  A build step and npm toolchain are allowed for this app only.
- Kiosk and waiting-room display remain small, dependency-free HTML pages in
  `frontend/public/`; they must not require a build to be edited.
- The built SPA is served by FastAPI from `frontend/dist`. `npm run build` must
  succeed before a phase gate passes; built assets are not committed.
- All existing UI contracts stay: `textContent` only, no `innerHTML`, the kiosk
  and display never show anything beyond ticket codes, and the console keeps its
  single-flight action guard.
- No Supabase key may ever be shipped to the browser. All Supabase calls are
  server-mediated; the browser only holds an HttpOnly session cookie and a CSRF token.
- Authentication and RBAC are enforced in FastAPI dependencies, never only in the UI.

## Upgrade phases
- Keep all existing architecture, privacy and style rules.
- One upgrade phase at a time. Stop after its GATE and show the real command output.
- Never claim a test, screenshot or manual check you did not actually run.
- Never delete or weaken an existing test to make it pass. If one must change, explain why and wait for user approval.
- Never write secrets into tracked files, logs or test output.
- Never run `git commit`, `git push`, `git tag`, `merge` or `reset` yourself. After a GATE passes, show the exact git commands (`git status`, `git add` with named files, `git commit` with a message) and wait for the user to run them. Show the push command separately.
