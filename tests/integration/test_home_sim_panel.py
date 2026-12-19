"""Integration tests for Phase 12 simulation control panel HTML, static assets, and DOM safety."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app

HQMS_ROOT = Path(__file__).resolve().parents[2]
STATIC_DIR = HQMS_ROOT / "app" / "static"


def test_spa_shell_served_at_root() -> None:
    """GET / serves the built React shell, not the legacy simulation page."""
    with TestClient(app) as client:
        response = client.get("/")
    assert response.status_code == 200
    assert '<div id="root">' in response.text
    assert 'id="sim-panel"' not in response.text


def test_legacy_page_contains_simulation_panel_contract() -> None:
    """The legacy simulation banner, controls, chart, timeline, and runs table still serve."""
    with TestClient(app) as client:
        response = client.get("/legacy-3d")
    assert response.status_code == 200
    html = response.text

    required_ids = [
        "clinic-canvas",
        "mode-live",
        "mode-sim",
        "fallback-2d",
        "fallback-list",
        "stat-waiting",
        "stat-serving",
        "stat-avg-wait",
        "sim-banner",
        "sim-clock",
        "sim-elapsed",
        "sim-active-scenario",
        "sim-server-mode",
        "sim-panel",
        "sim-panel-toggle",
        "sim-error",
        "sim-guided-demo",
        "sim-guided-banner",
        "sim-guided-title",
        "sim-guided-text",
        "sim-guided-rules",
        "sim-play",
        "sim-pause",
        "sim-step",
        "sim-reset",
        "sim-seed",
        "sim-doctor-select",
        "sim-add-emergency",
        "sim-add-urgent",
        "sim-add-routine",
        "sim-add-doctor",
        "sim-remove-doctor",
        "sim-call-next",
        "sim-start",
        "sim-complete",
        "sim-no-show",
        "sim-wait-chart",
        "sim-timeline",
        "sim-save-run",
        "sim-runs-table",
        "sim-runs-body",
    ]
    for dom_id in required_ids:
        assert f'id="{dom_id}"' in html, f"Missing element id={dom_id!r}"

    assert "SIMULATION" in html
    assert "Step (+5 min)" in html
    assert "Guided demo" in html
    assert "Save run" in html

    for scenario in ("opd_day", "surge", "staffing", "no_show_aging", "full_day"):
        assert f'data-scenario-card="{scenario}"' in html
        assert f'data-run-scenario="{scenario}"' in html

    for rule in ("atomic_calling", "fifo", "priority_order", "aging", "no_show_expiry"):
        assert f'data-guided-rule="{rule}"' in html

    for speed in ("1", "5", "20"):
        assert f'data-sim-speed="{speed}"' in html

    for column in (
        "Scenario",
        "Seed",
        "Minutes",
        "Patients",
        "E Wait",
        "U Wait",
        "R Wait",
        "Throughput",
        "No-Show",
        "Saved At",
    ):
        assert f"<th>{column}</th>" in html


def test_simulation_static_assets_served() -> None:
    """All simulation panel CSS and JS ES modules serve HTTP 200."""
    paths = [
        "/static/js/sim_panel.js",
        "/static/js/sim_state.js",
        "/static/js/api.js",
        "/static/js/ui.js",
        "/static/css/app.css",
    ]
    with TestClient(app) as client:
        for path in paths:
            res = client.get(path)
            assert res.status_code == 200, f"Expected 200 for {path}, got {res.status_code}"


def test_no_unsafe_html_injection_in_home_and_js() -> None:
    """Home HTML and JS modules never use innerHTML, outerHTML, or insertAdjacentHTML."""
    targets = [STATIC_DIR / "index.html", *sorted((STATIC_DIR / "js").glob("*.js"))]
    assert len(targets) >= 6
    forbidden = ("innerHTML", "outerHTML", "insertAdjacentHTML")
    for path in targets:
        text = path.read_text(encoding="utf-8")
        for token in forbidden:
            assert token not in text, f"Forbidden {token!r} found in {path}"


def test_guided_demo_resumes_past_240m_without_repausing() -> None:
    """Resuming play() after Guided Demo auto-pauses at t=240m continues past t=245m."""
    node_bin = shutil.which("node")
    if not node_bin:
        pytest.skip("Node.js binary not available in test environment")

    js_dir_url = (STATIC_DIR / "js").as_uri() + "/"
    sim_panel_url = (STATIC_DIR / "js" / "sim_panel.js").as_uri()

    script = f"""
    import assert from "node:assert/strict";
    import {{ register }} from "node:module";

    const loaderSrc = `
      export async function resolve(specifier, context, nextResolve) {{
        if (specifier.startsWith("/static/js/")) {{
          const rel = "." + specifier.slice("/static/js".length);
          const url = new URL(rel, {json.dumps(js_dir_url)}).href;
          return {{ shortCircuit: true, url }};
        }}
        return nextResolve(specifier, context);
      }}
    `;
    register("data:text/javascript;base64," + Buffer.from(loaderSrc).toString("base64"));

    const elements = new Map();
    function makeEl(id = "") {{
      const classes = new Set();
      return {{
        id,
        hidden: false,
        disabled: false,
        textContent: "",
        value: id === "sim-seed" ? "42" : "",
        dataset: {{}},
        classList: {{
          toggle(name, force) {{
            if (force === undefined) {{
              if (classes.has(name)) {{ classes.delete(name); return false; }}
              classes.add(name); return true;
            }}
            if (force) classes.add(name); else classes.delete(name);
            return Boolean(force);
          }},
          contains: (name) => classes.has(name),
        }},
        addEventListener() {{}},
        setAttribute() {{}},
        replaceChildren() {{}},
        appendChild() {{}},
        append() {{}},
        querySelector: () => null,
      }};
    }}

    globalThis.document = {{
      getElementById(id) {{
        if (!elements.has(id)) elements.set(id, makeEl(id));
        return elements.get(id);
      }},
      querySelectorAll: () => [],
      createElement: (tag) => makeEl(tag),
    }};
    globalThis.window = {{
      localStorage: {{
        getItem: () => null,
        setItem: () => {{}},
      }},
    }};

    let elapsed = 235;
    function snapshot(minutes) {{
      return {{
        session_id: "sess-guided-1",
        scenario: "full_day",
        seed: 42,
        mode: "autoplay",
        virtual_time: "2026-01-12T12:00:00Z",
        elapsed_minutes: minutes,
        doctors: [{{ id: 1, name: "Doctor 1", is_active: true, current_entry: null }}],
        waiting: [],
        active_entries: [],
        metrics: {{
          total_entries: 10,
          by_triage: {{
            EMERGENCY: {{ count: 1, wait_mean_min: 1.0 }},
            URGENT: {{ count: 2, wait_mean_min: 3.0 }},
            ROUTINE: {{ count: 7, wait_mean_min: 5.0 }},
          }},
          throughput_per_hour: 4.0,
          no_show_rate: 0.1,
        }},
        events: [],
      }};
    }}

    globalThis.fetch = async (url) => {{
      if (url === "/api/sim/sessions") {{
        elapsed = 235;
        return {{ ok: true, status: 201, json: async () => snapshot(elapsed) }};
      }}
      if (url.endsWith("/step")) {{
        elapsed += 5;
        return {{ ok: true, status: 200, json: async () => snapshot(elapsed) }};
      }}
      if (url.startsWith("/api/sim/runs")) {{
        return {{ ok: true, status: 200, json: async () => [] }};
      }}
      throw new Error("Unexpected fetch: " + url);
    }};

    const {{ createSimulationPanel }} = await import({json.dumps(sim_panel_url)});
    const panel = createSimulationPanel({{
      pool: null,
      onCameraPreset: () => {{}},
      onStateSnapshot: () => {{}},
      isSimMode: () => true,
    }});

    await panel.enterSimMode();
    await panel.startGuidedDemo();

    const playBtn = document.getElementById("sim-play");
    const pauseBtn = document.getElementById("sim-pause");
    const elapsedEl = document.getElementById("sim-elapsed");

    // First 20x tick advances 235 -> 240 and auto-pauses.
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(elapsedEl.textContent, "t = 240m");
    assert.equal(pauseBtn.disabled, true, "Guided demo must auto-pause at t=240m");
    assert.equal(playBtn.disabled, false, "Play button must be enabled to resume");

    // Resuming play() must keep playing past t=245m and t=250m without re-pausing.
    await panel.play();
    await new Promise((r) => setTimeout(r, 400));
    assert.ok(elapsed >= 245, "Expected elapsed >= 245 after resuming, got " + elapsed);
    assert.equal(pauseBtn.disabled, false, "Resumed guided demo must not re-pause at 245m");
    assert.equal(playBtn.disabled, true, "Play button must stay disabled while playing");

    await new Promise((r) => setTimeout(r, 350));
    assert.ok(elapsed >= 250, "Expected continuous playback past 250m, got " + elapsed);
    assert.equal(pauseBtn.disabled, false, "Playback must continue uninterrupted past 250m");

    panel.pause();
    assert.equal(pauseBtn.disabled, true);
    console.log("OK");
    """

    result = subprocess.run(
        [node_bin, "--input-type=module", "-e", script],
        cwd=HQMS_ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, (
        f"Node ESM test failed:\nSTDOUT:\n{result.stdout}\nSTDERR:\n{result.stderr}"
    )
    assert "OK" in result.stdout

