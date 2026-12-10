"""Health endpoint tests."""

from fastapi.testclient import TestClient

from app.main import app


def test_health_ok() -> None:
    """NFR-06: the health endpoint reports a live API."""
    response = TestClient(app).get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
