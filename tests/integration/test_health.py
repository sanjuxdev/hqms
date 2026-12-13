"""Health endpoint tests."""

import asyncio

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base
from app.main import _expire_called_entries, app


def test_health_ok() -> None:
    """NFR-06: the health endpoint reports a live API."""
    response = TestClient(app).get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_expiry_worker_sleeps_for_30_seconds(monkeypatch) -> None:
    """FR-13: the lifespan worker checks expiry on a 30-second interval."""
    delays = []

    async def stop_after_first_sleep(seconds: float) -> None:
        delays.append(seconds)
        raise asyncio.CancelledError

    monkeypatch.setattr("app.main.asyncio.sleep", stop_after_first_sleep)
    with pytest.raises(asyncio.CancelledError):
        asyncio.run(_expire_called_entries())
    assert delays == [30]


def test_startup_with_empty_db(monkeypatch, tmp_path) -> None:
    """NFR-07: startup initializes an empty DB and adds synthetic doctor records."""
    from app import main

    engine = create_engine(f"sqlite:///{tmp_path / 'startup.db'}")
    factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    monkeypatch.setattr(main, "init_db", lambda: Base.metadata.create_all(engine))
    monkeypatch.setattr(main, "SessionLocal", factory)
    try:
        with TestClient(app):
            with factory() as session:
                doctors = session.query(main.Doctor).all()
        assert [doctor.name for doctor in doctors] == ["Doctor 1", "Doctor 2"]
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


def test_swagger_docs_and_openapi_load() -> None:
    """Phase 0: the interactive API docs and schema are served successfully."""
    with TestClient(app) as client:
        docs = client.get("/docs")
        schema = client.get("/openapi.json")

    assert docs.status_code == 200
    assert "swagger-ui" in docs.text.lower()
    assert schema.status_code == 200
    assert schema.json()["info"]["title"] == "Hospital Queue Management System"
