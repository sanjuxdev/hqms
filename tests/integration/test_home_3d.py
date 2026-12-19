"""Tests for the Phase 11 3D home page and vendored offline assets."""

from fastapi.testclient import TestClient

from app.main import app


def test_home_serves_built_spa_shell() -> None:
    """GET / serves the built React shell, not the legacy 3D page."""
    client = TestClient(app)
    response = client.get("/")
    assert response.status_code == 200
    assert '<div id="root">' in response.text
    assert "/assets/" in response.text
    assert "HQMS Mission Control" not in response.text


def test_legacy_3d_page_still_serves_import_map() -> None:
    """The 3D scene remains reachable at /legacy-3d with its offline import map."""
    client = TestClient(app)
    response = client.get("/legacy-3d")
    assert response.status_code == 200
    assert "HQMS Mission Control" in response.text
    assert '"three": "/static/vendor/three/build/three.module.js"' in response.text
    assert "/static/js/ui.js" in response.text


def test_vendored_assets_are_served_offline() -> None:
    """All vendored Three.js, GSAP, and Chart.js files are served under /static/vendor/."""
    client = TestClient(app)
    paths = [
        "/static/vendor/three/build/three.module.js",
        "/static/vendor/three/build/three.core.js",
        "/static/vendor/three/examples/jsm/controls/OrbitControls.js",
        "/static/vendor/gsap/gsap.min.js",
        "/static/vendor/chart.js/chart.umd.js",
        "/static/css/app.css",
        "/static/js/api.js",
        "/static/js/scene.js",
        "/static/js/patients.js",
        "/static/js/animation.js",
        "/static/js/ui.js",
    ]
    for path in paths:
        res = client.get(path)
        assert res.status_code == 200, f"Expected 200 for {path}, got {res.status_code}"
