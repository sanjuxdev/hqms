# Phase 0: Project Setup and Skeleton

**Goal:** a running, tested, empty FastAPI app with tooling and CI so every later phase has a safe base.
**Prerequisite:** none. **Sprint 1.**

## Tasks

1. Create repo and folders from `docs/ARCHITECTURE.md`.
   ```bash
   mkdir hqms && cd hqms && git init
   python -m venv .venv && source .venv/bin/activate
   ```
2. `requirements.txt`
   ```
   fastapi
   uvicorn[standard]
   sqlalchemy>=2.0
   pydantic>=2.0
   pandas
   pytest
   pytest-cov
   httpx
   ruff
   faker
   ```
   After installing, run `pip freeze > requirements.lock.txt` to pin versions.
3. `pytest.ini`
   ```ini
   [pytest]
   testpaths = tests
   addopts = -q
   ```
4. `ruff.toml`
   ```toml
   line-length = 100
   target-version = "py311"
   [lint]
   select = ["E", "F", "I", "B"]
   ```
5. `.gitignore`: `.venv/`, `__pycache__/`, `*.db`, `.pytest_cache/`, `.coverage`.
6. `app/config.py`
   ```python
   import os

   class Settings:
       db_url: str = os.getenv("HQMS_DB_URL", "sqlite:///./hqms.db")
       grace_minutes: int = int(os.getenv("HQMS_GRACE_MINUTES", "10"))
       aging_minutes: int = int(os.getenv("HQMS_AGING_MINUTES", "60"))

   settings = Settings()
   ```
7. `app/main.py`
   ```python
   from fastapi import FastAPI

   app = FastAPI(title="Hospital Queue Management System")

   @app.get("/api/health")
   def health():
       return {"status": "ok"}
   ```
8. `tests/conftest.py` with the `FakeClock` from `docs/TESTING_STRATEGY.md`.
9. `tests/integration/test_health.py`
   ```python
   from fastapi.testclient import TestClient
   from app.main import app

   def test_health_ok():
       r = TestClient(app).get("/api/health")
       assert r.status_code == 200
       assert r.json() == {"status": "ok"}
   ```
10. Optional CI: `.github/workflows/ci.yml` running `pip install -r requirements.txt`, `ruff check .`, `pytest`.
11. Create the GitHub Project board now (columns: Backlog, Sprint, In Progress, Testing, Done) and add one issue per phase task. **This is your agile board evidence.**

## GATE 0

- [ ] `pytest` passes (at least 1 test)
- [ ] `ruff check .` clean
- [ ] `uvicorn app.main:app` starts and `/docs` loads
- [ ] Folder structure matches ARCHITECTURE.md
- [ ] GitHub Project board exists with Phase 0-7 issues
- [ ] `git tag phase-0-pass`

## Portfolio evidence
Screenshot of the board (item 6), initial backlog. Start `docs/DEFECTS.md`.
