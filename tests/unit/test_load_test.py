"""Unit checks for deterministic load-test measurement helpers."""

from types import SimpleNamespace

from scripts.load_test import _percentile, _request


def test_percentile_uses_nearest_rank_in_milliseconds() -> None:
    """NFR-01: the load harness reports nearest-rank latency percentiles."""
    assert _percentile([30.0, 10.0, 20.0, 40.0], 0.50) == 20.0
    assert _percentile([30.0, 10.0, 20.0, 40.0], 0.95) == 40.0
    assert _percentile([], 0.95) == 0.0


def test_request_helper_returns_status_and_nonnegative_latency() -> None:
    """NFR-01: each measured call records HTTP status and elapsed milliseconds."""

    class FakeClient:
        def post(self, path: str, json: dict[str, int]) -> SimpleNamespace:
            assert path == "/api/test"
            assert json == {"sample": 1}
            return SimpleNamespace(status_code=201)

    status, elapsed = _request(FakeClient(), "/api/test", {"sample": 1})
    assert status == 201
    assert elapsed >= 0
