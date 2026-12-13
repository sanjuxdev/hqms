"""Health endpoint tests."""

from fastapi.testclient import TestClient

from app.main import app


def test_health_ok() -> None:
    """NFR-06: the health endpoint reports a live API."""
    response = TestClient(app).get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_swagger_docs_and_openapi_load() -> None:
    """Phase 0: the interactive API docs and schema are served successfully."""
    with TestClient(app) as client:
        docs = client.get("/docs")
        schema = client.get("/openapi.json")

    assert docs.status_code == 200
    assert "swagger-ui" in docs.text.lower()
    assert schema.status_code == 200
    assert schema.json()["info"]["title"] == "Hospital Queue Management System"
