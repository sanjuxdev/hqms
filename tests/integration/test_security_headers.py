"""Security header and CSP regression tests."""

from fastapi.testclient import TestClient

from app.main import app


def test_security_headers_on_api_and_pages() -> None:
    """Every response carries CSP and browser-isolation headers."""
    with TestClient(app) as client:
        for path in ("/api/health", "/kiosk.html", "/display.html", "/"):
            response = client.get(path)
            assert response.status_code == 200, path
            csp = response.headers["content-security-policy"]
            assert "default-src 'self'" in csp
            assert "frame-ancestors 'none'" in csp
            assert "object-src 'none'" in csp
            assert "connect-src 'self' blob:" in csp
            assert response.headers["x-content-type-options"] == "nosniff"
            assert response.headers["x-frame-options"] == "DENY"
            assert response.headers["referrer-policy"] == "same-origin"
            assert "camera=()" in response.headers["permissions-policy"]


def test_unknown_api_path_does_not_leak_spa_shell() -> None:
    """The catch-all returns JSON 404 under /api instead of the SPA shell."""
    with TestClient(app) as client:
        response = client.get("/api/does-not-exist")
    assert response.status_code == 404
    assert response.json() == {"detail": "Not Found"}
