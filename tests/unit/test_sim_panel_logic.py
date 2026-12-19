"""Unit tests for Phase 12 simulation panel pure logic, API client, and animation safety."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

HQMS_ROOT = Path(__file__).resolve().parents[2]
JS_DIR = HQMS_ROOT / "app" / "static" / "js"


def _run_node_esm(script: str) -> str:
    node_bin = shutil.which("node")
    if not node_bin:
        pytest.skip("Node.js binary not available in test environment")
    result = subprocess.run(
        [node_bin, "--input-type=module", "-e", script],
        cwd=HQMS_ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    if result.returncode != 0:
        raise AssertionError(
            f"Node ESM test failed (exit {result.returncode}):\n"
            f"STDOUT:\n{result.stdout}\nSTDERR:\n{result.stderr}"
        )
    return result.stdout


def test_sim_state_scenarios_and_speeds() -> None:
    """sim_state.js exports all 5 scenarios with camera presets and exact speed configs."""
    sim_state_url = (JS_DIR / "sim_state.js").as_uri()
    out = _run_node_esm(
        f"""
        import assert from "node:assert/strict";
        import {{
          SCENARIO_DEFS,
          getScenarioDef,
          SPEED_CONFIGS,
          getSpeedConfig,
        }} from {json.dumps(sim_state_url)};

        assert.equal(SCENARIO_DEFS.length, 5);
        assert.deepEqual(
          SCENARIO_DEFS.map((s) => s.id),
          ["opd_day", "surge", "staffing", "no_show_aging", "full_day"]
        );
        assert.equal(getScenarioDef("opd_day").cameraPreset, "overview");
        assert.equal(getScenarioDef("surge").cameraPreset, "waiting");
        assert.equal(getScenarioDef("staffing").cameraPreset, "doctors");
        assert.equal(getScenarioDef("no_show_aging").cameraPreset, "waiting");
        assert.equal(getScenarioDef("full_day").cameraPreset, "overview");

        assert.deepEqual(SPEED_CONFIGS[1], {{
          multiplier: 1,
          minutes: 1,
          delayMs: 1000,
          moveDuration: 0.75,
          fadeDuration: 0.5,
        }});
        assert.deepEqual(SPEED_CONFIGS[5], {{
          multiplier: 5,
          minutes: 1,
          delayMs: 200,
          moveDuration: 0.25,
          fadeDuration: 0.18,
        }});
        assert.deepEqual(SPEED_CONFIGS[20], {{
          multiplier: 20,
          minutes: 5,
          delayMs: 250,
          moveDuration: 0.1,
          fadeDuration: 0.1,
        }});
        assert.equal(getSpeedConfig(999).multiplier, 1);
        console.log("OK");
        """
    )
    assert "OK" in out


def test_parse_strict_seed_validation() -> None:
    """parseStrictSeed accepts signed 32-bit ints and rejects decimals, strings, and overflow."""
    sim_state_url = (JS_DIR / "sim_state.js").as_uri()
    out = _run_node_esm(
        f"""
        import assert from "node:assert/strict";
        import {{ parseStrictSeed }} from {json.dumps(sim_state_url)};

        assert.deepEqual(parseStrictSeed("42"), {{ ok: true, value: 42 }});
        assert.deepEqual(parseStrictSeed(" -7 "), {{ ok: true, value: -7 }});
        assert.deepEqual(parseStrictSeed("-0"), {{ ok: true, value: 0 }});
        assert.deepEqual(parseStrictSeed(-2147483648), {{ ok: true, value: -2147483648 }});
        assert.deepEqual(parseStrictSeed("2147483647"), {{ ok: true, value: 2147483647 }});

        const badSeeds = [
          "", "   ", "42.5", "abc", "42px", "1e2",
          "2147483648", "-2147483649", null, undefined,
        ];
        for (const bad of badSeeds) {{
          const res = parseStrictSeed(bad);
          assert.equal(res.ok, false, `Expected failure for ${{String(bad)}}`);
          assert.equal(typeof res.error, "string");
          assert.ok(res.error.length > 0);
        }}
        console.log("OK");
        """
    )
    assert "OK" in out


def test_get_action_validity_rules() -> None:
    """getActionValidity enforces all 9 manual action preconditions from SPEC §3.3."""
    sim_state_url = (JS_DIR / "sim_state.js").as_uri()
    out = _run_node_esm(
        f"""
        import assert from "node:assert/strict";
        import {{ getActionValidity }} from {json.dumps(sim_state_url)};

        // 1. No session
        const noSession = getActionValidity(null, 1);
        assert.equal(noSession.hasSession, false);
        assert.equal(noSession.addEmergency, false);
        assert.equal(noSession.addDoctor, false);
        assert.equal(noSession.callNext, false);

        // 2. Idle active doctor, empty queue
        const idleEmpty = getActionValidity(
          {{
            session_id: "s1",
            waiting: [],
            doctors: [{{ id: 1, name: "Doctor 1", is_active: true, current_entry: null }}],
          }},
          1
        );
        assert.equal(idleEmpty.addEmergency, true);
        assert.equal(idleEmpty.addUrgent, true);
        assert.equal(idleEmpty.addRoutine, true);
        assert.equal(idleEmpty.addDoctor, true);
        assert.equal(idleEmpty.removeDoctor, true);
        assert.equal(idleEmpty.callNext, false);
        assert.equal(idleEmpty.start, false);
        assert.equal(idleEmpty.complete, false);
        assert.equal(idleEmpty.noShow, false);

        // 3. Idle active doctor with waiting patients
        const canCall = getActionValidity(
          {{
            session_id: "s1",
            waiting: [{{ id: 10, ticket_code: "E-001", triage_level: 1 }}],
            doctors: [{{ id: 1, name: "Doctor 1", is_active: true, current_entry: null }}],
          }},
          999 // falls back to first doctor
        );
        assert.equal(canCall.selectedDoctor.id, 1);
        assert.equal(canCall.callNext, true);

        // 4. CALLED entry
        const calledState = getActionValidity(
          {{
            session_id: "s1",
            waiting: [{{ id: 11, ticket_code: "R-002", triage_level: 3 }}],
            doctors: [
              {{
                id: 2,
                name: "Doctor 2",
                is_active: true,
                current_entry: {{ id: 10, status: "CALLED" }},
              }},
            ],
          }},
          2
        );
        assert.equal(calledState.callNext, false);
        assert.equal(calledState.start, true);
        assert.equal(calledState.noShow, true);
        assert.equal(calledState.complete, false);

        // 5. IN_SERVICE entry
        const inService = getActionValidity(
          {{
            session_id: "s1",
            waiting: [],
            doctors: [
              {{
                id: 2,
                name: "Doctor 2",
                is_active: true,
                current_entry: {{ id: 10, status: "IN_SERVICE" }},
              }},
            ],
          }},
          2
        );
        assert.equal(inService.start, false);
        assert.equal(inService.noShow, false);
        assert.equal(inService.complete, true);

        // 6. Off-duty doctor
        const offDuty = getActionValidity(
          {{
            session_id: "s1",
            waiting: [{{ id: 11 }}],
            doctors: [{{ id: 3, name: "Doctor 3", is_active: false, current_entry: null }}],
          }},
          3
        );
        assert.equal(offDuty.removeDoctor, false);
        assert.equal(offDuty.callNext, false);
        console.log("OK");
        """
    )
    assert "OK" in out


def test_session_queue_locking_and_serialization() -> None:
    """createSessionQueue enforces single-in-flight step lock, FIFO serialization, and epochs."""
    sim_state_url = (JS_DIR / "sim_state.js").as_uri()
    out = _run_node_esm(
        f"""
        import assert from "node:assert/strict";
        import {{ createSessionQueue }} from {json.dumps(sim_state_url)};

        const q = createSessionQueue();
        const e1 = q.nextEpoch();
        assert.equal(q.isEpochCurrent(e1), true);
        const e2 = q.nextEpoch();
        assert.equal(q.isEpochCurrent(e1), false);
        assert.equal(q.isEpochCurrent(e2), true);

        const order = [];
        let releaseStep;
        const stepBarrier = new Promise((resolve) => {{ releaseStep = resolve; }});

        const stepPromise1 = q.runStep("sess-1", async () => {{
          order.push("step1-start");
          await stepBarrier;
          order.push("step1-end");
          return "s1";
        }});
        assert.equal(q.isStepInFlight("sess-1"), true);

        // Concurrent step on same session is skipped immediately
        const stepPromise2 = q.runStep("sess-1", async () => {{
          order.push("step2-should-not-run");
          return "s2";
        }});
        const res2 = await stepPromise2;
        assert.equal(res2.skipped, true);

        // Reset/action queued on same session waits behind active step
        const resetPromise = q.enqueue("sess-1", async () => {{
          order.push("reset-run");
          return "reset";
        }});

        // Different session is NOT blocked by sess-1
        const otherRes = await q.enqueue("sess-2", async () => {{
          order.push("other-session");
          return "ok";
        }});
        assert.equal(otherRes, "ok");
        assert.deepEqual(order, ["step1-start", "other-session"]);

        releaseStep();
        const res1 = await stepPromise1;
        const resetRes = await resetPromise;
        assert.deepEqual(res1, {{ skipped: false, value: "s1" }});
        assert.equal(resetRes, "reset");
        assert.equal(q.isStepInFlight("sess-1"), false);
        assert.deepEqual(order, ["step1-start", "other-session", "step1-end", "reset-run"]);

        // Error in queued op must not poison queue
        await assert.rejects(
          q.enqueue("sess-1", async () => {{ throw new Error("boom"); }}),
          /boom/
        );
        const afterErr = await q.enqueue("sess-1", async () => "recovered");
        assert.equal(afterErr, "recovered");
        console.log("OK");
        """
    )
    assert "OK" in out


def test_guided_rules_chart_storage_and_formatters() -> None:
    """Guided rules, duplicate-label chart guard, storage merge, and UTC formatting work."""
    sim_state_url = (JS_DIR / "sim_state.js").as_uri()
    out = _run_node_esm(
        f"""
        import assert from "node:assert/strict";
        import {{
          GUIDED_RULES,
          evaluateGuidedRules,
          SAVED_RUNS_STORAGE_KEY,
          loadSavedRunsFromStorage,
          persistSavedRunsToStorage,
          mergeSavedRuns,
          createChartSeries,
          upsertChartPoint,
          formatVirtualClockUtc,
          updateEntryMetaMap,
        }} from {json.dumps(sim_state_url)};

        assert.equal(GUIDED_RULES.length, 5);
        assert.equal(SAVED_RUNS_STORAGE_KEY, "hqms.sim.savedRuns.v1");

        // Guided rule monotonic progression
        let evalRes = evaluateGuidedRules({{
          scenario: "full_day",
          elapsed_minutes: 10,
          virtual_time: "2026-01-12T08:10:00Z",
          waiting: [
            {{ id: 1, triage_level: 3, arrived_at: "2026-01-12T08:01:00Z" }},
            {{ id: 2, triage_level: 3, arrived_at: "2026-01-12T08:02:00Z" }},
          ],
          active_entries: [{{ id: 3, triage_level: 3, arrived_at: "2026-01-12T08:00:00Z" }}],
          events: [{{ event_type: "CALLED" }}],
          metrics: {{ total_entries: 3, no_show_rate: 0 }},
        }});
        assert.equal(evalRes.triggered.has("atomic_calling"), true);
        assert.equal(evalRes.triggered.has("fifo"), true);
        assert.equal(evalRes.shouldPause, false);

        // Priority order + aging + no_show_expiry
        evalRes = evaluateGuidedRules(
          {{
            scenario: "full_day",
            elapsed_minutes: 240,
            virtual_time: "2026-01-12T12:00:00Z",
            waiting: [
              {{ id: 4, triage_level: 1, arrived_at: "2026-01-12T11:55:00Z" }},
              {{ id: 5, triage_level: 3, arrived_at: "2026-01-12T10:30:00Z" }},
            ],
            active_entries: [],
            events: [{{ event_type: "NO_SHOW" }}],
            metrics: {{ total_entries: 20, no_show_rate: 0.2 }},
          }},
          evalRes.triggered
        );
        assert.equal(evalRes.triggered.size, 5);
        assert.equal(evalRes.shouldPause, true);
        assert.equal(evalRes.activeRule.id, "no_show_expiry");

        // Duplicate-label chart guard
        const series = createChartSeries();
        upsertChartPoint(series, {{
          elapsed_minutes: 5,
          metrics: {{
            by_triage: {{
              EMERGENCY: {{ wait_mean_min: 1.5 }},
              URGENT: {{ wait_mean_min: 3.0 }},
              ROUTINE: {{ wait_mean_min: null }},
            }},
          }},
        }});
        upsertChartPoint(series, {{
          elapsed_minutes: 5,
          metrics: {{
            by_triage: {{
              EMERGENCY: {{ wait_mean_min: 2.0 }},
              URGENT: {{ wait_mean_min: 3.5 }},
              ROUTINE: {{ wait_mean_min: 8.0 }},
            }},
          }},
        }});
        upsertChartPoint(series, {{
          elapsed_minutes: 10,
          metrics: {{
            by_triage: {{
              EMERGENCY: {{ wait_mean_min: 2.5 }},
              URGENT: {{ wait_mean_min: 4.0 }},
              ROUTINE: {{ wait_mean_min: 9.0 }},
            }},
          }},
        }});
        assert.deepEqual(series.labels, ["5m", "10m"]);
        assert.deepEqual(series.emergency, [2.0, 2.5]);
        assert.deepEqual(series.routine, [8.0, 9.0]);

        // Storage & merge
        const store = new Map();
        const mockStorage = {{
          getItem: (k) => (store.has(k) ? store.get(k) : null),
          setItem: (k, v) => store.set(k, v),
        }};
        store.set(SAVED_RUNS_STORAGE_KEY, "{{broken-json");
        assert.deepEqual(loadSavedRunsFromStorage(mockStorage), []);
        const merged = mergeSavedRuns(
          [{{ id: 2, scenario: "surge", created_at: "2026-01-12T09:00:00Z" }}],
          [
            {{ id: 2, scenario: "stale" }},
            {{ id: 1, scenario: "opd_day", created_at: "2026-01-12T08:00:00Z" }},
          ]
        );
        assert.equal(merged.length, 2);
        assert.equal(merged[0].id, 2);
        assert.equal(merged[0].scenario, "surge");
        persistSavedRunsToStorage(mockStorage, merged);
        assert.equal(loadSavedRunsFromStorage(mockStorage).length, 2);

        // UTC clock & entryMetaMap
        assert.equal(formatVirtualClockUtc("2026-01-12T08:05:00Z"), "08:05 UTC");
        const meta = new Map();
        updateEntryMetaMap(meta, {{
          waiting: [{{
            id: 10,
            ticket_code: "E-001",
            triage_level: 1,
            arrived_at: "2026-01-12T08:00:00Z",
          }}],
          doctors: [{{
            id: 1,
            current_entry: {{ id: 11, ticket_code: "R-002", triage_level: 3 }},
          }}],
        }});
        assert.equal(meta.get(10).ticket_code, "E-001");
        assert.equal(meta.get(11).ticket_code, "R-002");
        console.log("OK");
        """
    )
    assert "OK" in out


def test_api_client_endpoints_and_error_envelopes() -> None:
    """api.js functions hit the expected /api/sim/* routes and parse SimApiError cleanly."""
    api_url = (JS_DIR / "api.js").as_uri()
    out = _run_node_esm(
        f"""
        import assert from "node:assert/strict";
        import {{
          SimApiError,
          createSimSession,
          getSimSession,
          setSimMode,
          stepSimSession,
          runSimAction,
          resetSimSession,
          saveSimRun,
          listSimRuns,
          createOrStepSim,
        }} from {json.dumps(api_url)};

        const calls = [];
        globalThis.fetch = async (url, opts = {{}}) => {{
          calls.push({{ url, method: opts.method || "GET", body: opts.body || null }});
          if (url.includes("/err-domain")) {{
            return {{
              ok: false,
              status: 409,
              json: async () => ({{ error: {{ code: "DOCTOR_BUSY", message: "Doctor busy" }} }}),
            }};
          }}
          if (url.includes("/err-404")) {{
            return {{
              ok: false,
              status: 404,
              json: async () => ({{ detail: "Development endpoints are disabled" }}),
            }};
          }}
          return {{
            ok: true,
            status: 200,
            json: async () => ({{ session_id: "abc", ok: true }}),
          }};
        }};

        await createSimSession({{ scenario: "surge", seed: 7, mode: "autoplay" }});
        await getSimSession("abc");
        await setSimMode("abc", "manual");
        await stepSimSession("abc", 5);
        await runSimAction("abc", {{ action: "add_patient", triage_level: 1 }});
        await resetSimSession("abc");
        await saveSimRun("abc");
        await listSimRuns({{ scenario: "surge", limit: 25 }});
        await createOrStepSim("abc");

        assert.equal(calls[0].url, "/api/sim/sessions");
        assert.equal(calls[0].method, "POST");
        assert.equal(calls[1].url, "/api/sim/sessions/abc");
        assert.equal(calls[2].url, "/api/sim/sessions/abc/mode");
        assert.equal(calls[3].url, "/api/sim/sessions/abc/step");
        assert.equal(calls[4].url, "/api/sim/sessions/abc/actions");
        assert.equal(calls[5].url, "/api/sim/sessions/abc/reset");
        assert.equal(calls[6].url, "/api/sim/sessions/abc/save");
        assert.equal(calls[7].url, "/api/sim/runs?scenario=surge&limit=25");
        assert.equal(calls[8].url, "/api/sim/sessions/abc/step");

        await assert.rejects(
          getSimSession("err-domain"),
          (err) =>
            err instanceof SimApiError &&
            err.status === 409 &&
            err.code === "DOCTOR_BUSY" &&
            err.message === "Doctor busy"
        );
        await assert.rejects(
          getSimSession("err-404"),
          (err) =>
            err instanceof SimApiError &&
            err.status === 404 &&
            err.message.includes("Development endpoints are disabled")
        );
        console.log("OK");
        """
    )
    assert "OK" in out


def test_animation_and_patients_safety_contracts() -> None:
    """Verify GSAP tween kills, generation guard, reset(), speed scaling, and zero innerHTML."""
    for filename in ("api.js", "sim_state.js", "animation.js", "patients.js"):
        source = (JS_DIR / filename).read_text(encoding="utf-8")
        assert "innerHTML" not in source
        assert "outerHTML" not in source
        assert "insertAdjacentHTML" not in source

    anim_src = (JS_DIR / "animation.js").read_text(encoding="utf-8")
    assert "gsap.killTweensOf(camera.position)" in anim_src
    assert "gsap.killTweensOf(controls.target)" in anim_src
    assert "gsap.killTweensOf(mesh.scale)" in anim_src
    assert "gsap.killTweensOf(mesh.position)" in anim_src
    assert "gsap.killTweensOf(mesh.userData.mat)" in anim_src
    assert "mesh.userData.gen" in anim_src

    patients_src = (JS_DIR / "patients.js").read_text(encoding="utf-8")
    assert "reset()" in patients_src
    assert "this.active.clear()" in patients_src
    assert "mesh.userData.pulsing = false" in patients_src
    assert "mesh.scale.set(1, 1, 1)" in patients_src
    assert "mesh.userData.mat.opacity = 1" in patients_src
    assert "mesh.userData.gen" in patients_src
    assert "speedMultiplier" in patients_src
    assert "moveDuration" in patients_src
    assert "fadeDuration" in patients_src


def test_session_queue_run_step_rejection_no_unhandled_rejection() -> None:
    """Rejecting runStep fn must clear stepInFlight without emitting an unhandledRejection."""
    sim_state_url = (JS_DIR / "sim_state.js").as_uri()
    out = _run_node_esm(
        f"""
        import assert from "node:assert/strict";
        import {{ createSessionQueue }} from {json.dumps(sim_state_url)};

        const unhandled = [];
        process.on("unhandledRejection", (reason) => {{
          unhandled.push(reason);
        }});

        const q = createSessionQueue();
        await assert.rejects(
          q.runStep("sess-err", async () => {{
            throw new Error("step_404");
          }}),
          /step_404/
        );
        assert.equal(q.isStepInFlight("sess-err"), false);
        await new Promise((resolve) => setTimeout(resolve, 20));
        assert.equal(
          unhandled.length,
          0,
          `Expected 0 unhandled rejections, got ${{unhandled.length}}`
        );

        const nextStep = await q.runStep("sess-err", async () => "recovered");
        assert.deepEqual(nextStep, {{ skipped: false, value: "recovered" }});
        console.log("OK");
        """
    )
    assert "OK" in out


def test_api_client_sends_csrf_token_and_same_origin_credentials() -> None:
    """POST sim requests attach X-CSRF-Token from hqms_csrf cookie and same-origin credentials."""
    api_url = (JS_DIR / "api.js").as_uri()
    out = _run_node_esm(
        f"""
        import assert from "node:assert/strict";
        import {{
          createSimSession,
          stepSimSession,
          listSimRuns,
        }} from {json.dumps(api_url)};

        const calls = [];
        globalThis.fetch = async (url, opts = {{}}) => {{
          calls.push({{ url, opts }});
          return {{
            ok: true,
            status: 200,
            json: async () => ({{ session_id: "s-csrf" }}),
          }};
        }};

        // 1. With document undefined, requests still include same-origin and skip X-CSRF-Token
        delete globalThis.document;
        await createSimSession({{ scenario: "opd_day", seed: 42, mode: "autoplay" }});
        assert.equal(calls[0].opts.credentials, "same-origin");
        assert.equal(calls[0].opts.headers["X-CSRF-Token"], undefined);

        // 2. With hqms_csrf cookie present, POST sends X-CSRF-Token while GET omits it
        globalThis.document = {{
          cookie: "other=1; hqms_csrf=token%2B123%3Dabc; another=2",
        }};
        await createSimSession({{ scenario: "surge", seed: 7, mode: "autoplay" }});
        await stepSimSession("s-csrf", 5);
        await listSimRuns({{ limit: 10 }});

        assert.equal(calls[1].opts.credentials, "same-origin");
        assert.equal(calls[1].opts.headers["X-CSRF-Token"], "token+123=abc");
        assert.equal(calls[2].opts.credentials, "same-origin");
        assert.equal(calls[2].opts.headers["X-CSRF-Token"], "token+123=abc");
        assert.equal(calls[3].opts.credentials, "same-origin");
        assert.equal(calls[3].opts.headers["X-CSRF-Token"], undefined);
        console.log("OK");
        """
    )
    assert "OK" in out
