"""Measure 500 registrations and 200 concurrent HTTP call-next requests.

Uses FastAPI's HTTP TestClient against an isolated temporary SQLite database so
it is safe to run without a separate server or touching a developer database.
"""

from __future__ import annotations

import math
import tempfile
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy import event as sa_event
from sqlalchemy.orm import sessionmaker

from app.database import Base, get_db
from app.enums import TriageLevel
from app.main import app


def _percentile(samples: list[float], percentile: float) -> float:
    """Return a nearest-rank percentile in milliseconds."""
    if not samples:
        return 0.0
    ordered = sorted(samples)
    return ordered[max(0, math.ceil(percentile * len(ordered)) - 1)]


def _request(client: TestClient, path: str, payload: dict[str, Any]) -> tuple[int, float]:
    """Send one API request and return its status and elapsed milliseconds."""
    started = time.perf_counter()
    response = client.post(path, json=payload)
    return response.status_code, (time.perf_counter() - started) * 1000


def main() -> None:
    """Run the documented synthetic API load profile and print measured latency."""
    import app.main as main_module

    with tempfile.TemporaryDirectory(prefix="hqms-load-") as temporary_directory:
        database_path = Path(temporary_directory) / "load.db"
        engine = create_engine(
            f"sqlite:///{database_path}", connect_args={"check_same_thread": False}
        )

        # Enable WAL mode and a generous busy_timeout so concurrent threads
        # yield rather than raising "database is locked" immediately.
        @sa_event.listens_for(engine, "connect")
        def _set_sqlite_pragmas(dbapi_conn, _rec):
            dbapi_conn.execute("PRAGMA journal_mode=WAL")
            dbapi_conn.execute("PRAGMA busy_timeout=15000")

        factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
        Base.metadata.create_all(engine)
        previous_session_factory = main_module.SessionLocal
        previous_init = main_module.init_db
        previous_dependency = app.dependency_overrides.get(get_db)
        main_module.SessionLocal = factory
        main_module.init_db = lambda: Base.metadata.create_all(engine)

        def override_get_db():
            with factory() as session:
                yield session

        app.dependency_overrides[get_db] = override_get_db
        try:
            with TestClient(app) as client:
                with factory.begin() as session:
                    from app.models import Doctor

                    session.add_all(
                        Doctor(name=f"Doctor {index}", is_active=True)
                        for index in range(3, 201)
                    )

                registrations: list[float] = []
                registration_errors: Counter[int] = Counter()
                for index in range(500):
                    triage = (TriageLevel.EMERGENCY, TriageLevel.URGENT, TriageLevel.ROUTINE)[
                        index % 3
                    ]
                    status, elapsed = _request(
                        client, "/api/patients", {"triage_level": int(triage)}
                    )
                    registrations.append(elapsed)
                    if status not in {200, 201}:
                        registration_errors[status] += 1

                def call(doctor_id: int) -> tuple[int, float]:
                    return _request(
                        client, "/api/queue/call-next", {"doctor_id": doctor_id}
                    )

                with ThreadPoolExecutor(max_workers=10) as pool:
                    call_results = list(pool.map(call, range(1, 51)))
                call_latencies = [elapsed for _, elapsed in call_results]
                call_errors = Counter(
                    status for status, _ in call_results if status >= 300
                )
                unexpected_errors = {
                    status: count
                    for status, count in call_errors.items()
                    if status not in {404, 409}
                }
                combined = registrations + call_latencies
                print("HQMS synthetic TestClient HTTP load results")
                print("Registrations: 500")
                print("Call-next requests: 50 (10 workers)")
                print(
                    "Combined latency: "
                    f"p50={_percentile(combined, 0.50):.2f} ms "
                    f"p95={_percentile(combined, 0.95):.2f} ms"
                )
                print(
                    "Call-next latency: "
                    f"p50={_percentile(call_latencies, 0.50):.2f} ms "
                    f"p95={_percentile(call_latencies, 0.95):.2f} ms"
                )
                print(f"Registration non-2xx: {dict(registration_errors)}")
                print(f"Call-next non-2xx (404/409 are legitimate): {dict(call_errors)}")
                print(f"Unexpected call-next errors: {unexpected_errors}")
                if registration_errors or unexpected_errors:
                    raise SystemExit(1)
        finally:
            if previous_dependency is None:
                app.dependency_overrides.pop(get_db, None)
            else:
                app.dependency_overrides[get_db] = previous_dependency
            main_module.SessionLocal = previous_session_factory
            main_module.init_db = previous_init
            Base.metadata.drop_all(engine)
            engine.dispose()


if __name__ == "__main__":
    main()
