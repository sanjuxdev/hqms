"""HTTP checks for the no-build reception and queue display pages."""

from fastapi.testclient import TestClient

from app.main import app


def test_static_pages_return_expected_controls() -> None:
    """NFR-05: kiosk, console, and public display pages expose their controls."""
    with TestClient(app) as client:
        expectations = {
            "/kiosk.html": 'id="btn-emergency"',
            "/console.html": 'id="call-next"',
            "/display.html": 'id="now-serving"',
            "/dashboard.html": 'id="wait-chart"',
        }
        for path, expected in expectations.items():
            response = client.get(path)
            assert response.status_code == 200
            assert expected in response.text


def test_console_disables_actions_during_request() -> None:
    """NFR-05: doctor actions stay disabled during an in-flight request."""
    with TestClient(app) as client:
        response = client.get("/console.html")
    assert response.status_code == 200
    assert "let actionInFlight = false" in response.text
    assert "if (actionInFlight) return" in response.text
    assert "actionInFlight || Boolean(currentEntry)" in response.text


def test_static_assets_are_served() -> None:
    """NFR-06: shared stylesheet and JavaScript are served from static paths."""
    with TestClient(app) as client:
        css = client.get("/static/css/app.css")
        js = client.get("/static/js/common.js")
    assert css.status_code == js.status_code == 200
    assert "box-sizing" in css.text
    assert "async function api" in js.text
