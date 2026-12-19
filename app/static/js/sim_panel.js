import {
  createSimSession,
  stepSimSession,
  runSimAction,
  resetSimSession,
  saveSimRun,
  listSimRuns,
} from "/static/js/api.js";
import {
  getScenarioDef,
  getSpeedConfig,
  parseStrictSeed,
  getActionValidity,
  createSessionQueue,
  GUIDED_RULES,
  evaluateGuidedRules,
  loadSavedRunsFromStorage,
  persistSavedRunsToStorage,
  mergeSavedRuns,
  createChartSeries,
  upsertChartPoint,
  formatVirtualClockUtc,
  formatLocalDateTime,
  updateEntryMetaMap,
} from "/static/js/sim_state.js";

function safeStorage() {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function formatApiError(err) {
  if (!err) return "Unexpected simulation error.";
  if (err.status === 404 && err.code === "DEV_DISABLED_OR_NOT_FOUND") {
    return "Simulation API unavailable (404): enable HQMS_DEV=1 on the server.";
  }
  if (err.status === 404) {
    return err.message || "Simulation session or endpoint not found (404).";
  }
  if (err.message) return err.message;
  return "Simulation request failed.";
}

function fmtWait(val) {
  return typeof val === "number" && Number.isFinite(val) ? `${val.toFixed(1)}m` : "--";
}

function fmtThroughput(val) {
  return typeof val === "number" && Number.isFinite(val) ? `${val.toFixed(1)}/h` : "--";
}

function fmtNoShow(val) {
  return typeof val === "number" && Number.isFinite(val) ? `${(val * 100).toFixed(1)}%` : "--";
}

export function createSimulationPanel({
  pool,
  onCameraPreset,
  onStateSnapshot,
  isSimMode,
}) {
  const bannerEl = document.getElementById("sim-banner");
  const activeScenarioEl = document.getElementById("sim-active-scenario");
  const clockEl = document.getElementById("sim-clock");
  const elapsedEl = document.getElementById("sim-elapsed");
  const serverModeEl = document.getElementById("sim-server-mode");

  const panelEl = document.getElementById("sim-panel");
  const panelBodyEl = document.getElementById("sim-panel-body");
  const panelToggleBtn = document.getElementById("sim-panel-toggle");
  const errorEl = document.getElementById("sim-error");

  const guidedDemoBtn = document.getElementById("sim-guided-demo");
  const guidedBannerEl = document.getElementById("sim-guided-banner");
  const guidedTitleEl = document.getElementById("sim-guided-title");
  const guidedTextEl = document.getElementById("sim-guided-text");
  const guidedRuleEls = Array.from(document.querySelectorAll("[data-guided-rule]"));

  const seedInput = document.getElementById("sim-seed");
  const scenarioCards = Array.from(document.querySelectorAll("[data-scenario-card]"));
  const runScenarioBtns = Array.from(document.querySelectorAll("[data-run-scenario]"));
  const speedBtns = Array.from(document.querySelectorAll("[data-sim-speed]"));

  const playBtn = document.getElementById("sim-play");
  const pauseBtn = document.getElementById("sim-pause");
  const stepBtn = document.getElementById("sim-step");
  const resetBtn = document.getElementById("sim-reset");

  const doctorSelect = document.getElementById("sim-doctor-select");
  const addEmergencyBtn = document.getElementById("sim-add-emergency");
  const addUrgentBtn = document.getElementById("sim-add-urgent");
  const addRoutineBtn = document.getElementById("sim-add-routine");
  const addDoctorBtn = document.getElementById("sim-add-doctor");
  const removeDoctorBtn = document.getElementById("sim-remove-doctor");
  const callNextBtn = document.getElementById("sim-call-next");
  const startBtn = document.getElementById("sim-start");
  const completeBtn = document.getElementById("sim-complete");
  const noShowBtn = document.getElementById("sim-no-show");

  const chartCanvas = document.getElementById("sim-wait-chart");
  const chartFallbackEl = document.getElementById("sim-chart-fallback");
  const timelineEl = document.getElementById("sim-timeline");

  const saveRunBtn = document.getElementById("sim-save-run");
  const runsEmptyEl = document.getElementById("sim-runs-empty");
  const runsBodyEl = document.getElementById("sim-runs-body");

  const queue = createSessionQueue();
  const entryMetaMap = new Map();

  let sessionId = null;
  let state = null;
  let isPlaying = false;
  let autoplayTimer = null;
  let currentSpeed = 1;
  let selectedDoctorId = null;
  let guidedActive = false;
  let guidedTriggered = new Set();
  let guidedActiveRuleId = null;
  let guidedCompleted = false;
  let chartSeries = createChartSeries();
  let waitChart = null;
  let resetInFlight = false;
  let saveInFlight = false;
  let sessionCreateInFlight = false;
  let savedRuns = loadSavedRunsFromStorage(safeStorage());

  function showError(message) {
    if (!errorEl) return;
    errorEl.textContent = message;
    errorEl.hidden = false;
  }

  function clearError() {
    if (!errorEl) return;
    errorEl.textContent = "";
    errorEl.hidden = true;
  }

  function stopAutoplayTimer() {
    if (autoplayTimer !== null) {
      clearTimeout(autoplayTimer);
      autoplayTimer = null;
    }
  }

  function ensureChart() {
    if (!chartCanvas) return null;
    if (typeof window === "undefined" || typeof window.Chart !== "function") {
      chartCanvas.hidden = true;
      if (chartFallbackEl) chartFallbackEl.hidden = false;
      return null;
    }
    chartCanvas.hidden = false;
    if (chartFallbackEl) chartFallbackEl.hidden = true;
    if (!waitChart) {
      waitChart = new window.Chart(chartCanvas, {
        type: "line",
        data: {
          labels: [],
          datasets: [
            {
              label: "Emergency",
              data: [],
              borderColor: "#ef4444",
              backgroundColor: "rgba(239, 68, 68, 0.2)",
              borderWidth: 2,
              pointRadius: 2,
              tension: 0.2,
              spanGaps: true,
            },
            {
              label: "Urgent",
              data: [],
              borderColor: "#f59e0b",
              backgroundColor: "rgba(245, 158, 11, 0.2)",
              borderWidth: 2,
              pointRadius: 2,
              tension: 0.2,
              spanGaps: true,
            },
            {
              label: "Routine",
              data: [],
              borderColor: "#22c55e",
              backgroundColor: "rgba(34, 197, 94, 0.2)",
              borderWidth: 2,
              pointRadius: 2,
              tension: 0.2,
              spanGaps: true,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          plugins: {
            legend: {
              labels: {
                color: "#cbd5e1",
                boxWidth: 10,
                font: { size: 11 },
              },
            },
          },
          scales: {
            x: {
              ticks: { color: "#94a3b8", maxRotation: 0, autoSkip: true, maxTicksLimit: 8 },
              grid: { color: "rgba(148, 163, 184, 0.12)" },
            },
            y: {
              beginAtZero: true,
              ticks: { color: "#94a3b8" },
              grid: { color: "rgba(148, 163, 184, 0.12)" },
            },
          },
        },
      });
    }
    return waitChart;
  }

  function syncChartDisplay() {
    const chart = ensureChart();
    if (!chart) return;
    chart.data.labels = [...chartSeries.labels];
    chart.data.datasets[0].data = [...chartSeries.emergency];
    chart.data.datasets[1].data = [...chartSeries.urgent];
    chart.data.datasets[2].data = [...chartSeries.routine];
    chart.update("none");
  }

  function renderBanner() {
    if (!state) {
      if (activeScenarioEl) activeScenarioEl.textContent = "No active session";
      if (clockEl) clockEl.textContent = "--:-- UTC";
      if (elapsedEl) elapsedEl.textContent = "t = 0m";
      if (serverModeEl) serverModeEl.textContent = "idle";
      return;
    }
    const def = getScenarioDef(state.scenario);
    if (activeScenarioEl) activeScenarioEl.textContent = def.title;
    if (clockEl) clockEl.textContent = formatVirtualClockUtc(state.virtual_time);
    if (elapsedEl) elapsedEl.textContent = `t = ${state.elapsed_minutes ?? 0}m`;
    if (serverModeEl) serverModeEl.textContent = state.mode || "autoplay";
  }

  function renderScenarioCards() {
    const activeId = state ? state.scenario : null;
    for (const card of scenarioCards) {
      card.classList.toggle("is-active", card.dataset.scenarioCard === activeId);
    }
  }

  function renderDoctorSelect(validity) {
    if (!doctorSelect) return;
    const doctors = state && Array.isArray(state.doctors) ? state.doctors : [];
    selectedDoctorId = validity.selectedDoctor ? validity.selectedDoctor.id : null;
    doctorSelect.replaceChildren();
    if (doctors.length === 0) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "No doctors";
      doctorSelect.appendChild(opt);
      doctorSelect.disabled = true;
      return;
    }
    for (const doc of doctors) {
      const opt = document.createElement("option");
      opt.value = String(doc.id);
      const duty = doc.is_active ? "on duty" : "off duty";
      const ticket = doc.current_entry ? ` - ${doc.current_entry.ticket_code} (${doc.current_entry.status})` : "";
      opt.textContent = `${doc.name} (${duty})${ticket}`;
      if (doc.id === selectedDoctorId) {
        opt.selected = true;
      }
      doctorSelect.appendChild(opt);
    }
    doctorSelect.disabled = false;
  }

  function updateControls() {
    const hasSession = Boolean(sessionId && state);
    const stepBusy = Boolean(sessionId && queue.isStepInFlight(sessionId));
    const validity = getActionValidity(state, selectedDoctorId);

    renderDoctorSelect(validity);
    renderScenarioCards();

    if (playBtn) playBtn.disabled = !hasSession || isPlaying || resetInFlight || sessionCreateInFlight;
    if (pauseBtn) pauseBtn.disabled = !hasSession || !isPlaying || resetInFlight;
    if (stepBtn) stepBtn.disabled = !hasSession || stepBusy || resetInFlight || sessionCreateInFlight;
    if (resetBtn) resetBtn.disabled = !hasSession || resetInFlight || sessionCreateInFlight;
    if (saveRunBtn) saveRunBtn.disabled = !hasSession || saveInFlight || resetInFlight || sessionCreateInFlight;

    if (addEmergencyBtn) addEmergencyBtn.disabled = !validity.addEmergency || resetInFlight;
    if (addUrgentBtn) addUrgentBtn.disabled = !validity.addUrgent || resetInFlight;
    if (addRoutineBtn) addRoutineBtn.disabled = !validity.addRoutine || resetInFlight;
    if (addDoctorBtn) addDoctorBtn.disabled = !validity.addDoctor || resetInFlight;
    if (removeDoctorBtn) removeDoctorBtn.disabled = !validity.removeDoctor || resetInFlight;
    if (callNextBtn) callNextBtn.disabled = !validity.callNext || resetInFlight;
    if (startBtn) startBtn.disabled = !validity.start || resetInFlight;
    if (completeBtn) completeBtn.disabled = !validity.complete || resetInFlight;
    if (noShowBtn) noShowBtn.disabled = !validity.noShow || resetInFlight;
  }

  function renderTimeline() {
    if (!timelineEl) return;
    timelineEl.replaceChildren();
    const events = state && Array.isArray(state.events) ? state.events : [];
    if (events.length === 0) {
      const li = document.createElement("li");
      li.className = "sim-empty-note";
      li.textContent = state
        ? "No queue events yet for this session."
        : "Start a scenario to observe queue events.";
      timelineEl.appendChild(li);
      return;
    }

    const doctorById = new Map();
    if (state && Array.isArray(state.doctors)) {
      for (const doc of state.doctors) {
        doctorById.set(doc.id, doc.name);
      }
    }

    for (const ev of events.slice(0, 100)) {
      const li = document.createElement("li");
      li.className = "sim-timeline-item";

      const meta = entryMetaMap.get(ev.entry_id);
      const codeEl = document.createElement("span");
      codeEl.className = "sim-timeline-code";
      codeEl.textContent = meta && meta.ticket_code ? meta.ticket_code : `#${ev.entry_id}`;

      const descEl = document.createElement("span");
      descEl.className = "sim-timeline-desc";
      const transition = ev.from_status ? `${ev.from_status} -> ${ev.to_status}` : ev.to_status;
      const docName = ev.doctor_id != null ? doctorById.get(ev.doctor_id) || `Doctor ${ev.doctor_id}` : null;
      descEl.textContent = docName ? `${ev.event_type} (${transition}, ${docName})` : `${ev.event_type} (${transition})`;

      const timeEl = document.createElement("span");
      timeEl.className = "sim-timeline-time";
      timeEl.textContent = formatVirtualClockUtc(ev.occurred_at);

      li.append(codeEl, descEl, timeEl);
      timelineEl.appendChild(li);
    }
  }

  function renderGuidedDemo() {
    if (!guidedBannerEl) return;
    guidedBannerEl.hidden = !guidedActive;
    if (!guidedActive) return;

    const activeRule = GUIDED_RULES.find((r) => r.id === guidedActiveRuleId) || null;
    if (guidedCompleted) {
      if (guidedTitleEl) {
        guidedTitleEl.textContent = activeRule
          ? `Guided demo complete (${activeRule.title})`
          : "Guided demo complete (240m)";
      }
      if (guidedTextEl) {
        guidedTextEl.textContent =
          "Full 240-minute clinic day finished. Pause, inspect metrics, or save this run for comparison.";
      }
    } else if (activeRule) {
      if (guidedTitleEl) guidedTitleEl.textContent = activeRule.title;
      if (guidedTextEl) guidedTextEl.textContent = activeRule.caption;
    } else {
      if (guidedTitleEl) guidedTitleEl.textContent = "Full Day Walkthrough";
      if (guidedTextEl) {
        guidedTextEl.textContent =
          "Running full_day at 20x speed. Watching for atomic calling, FIFO, priority order, aging, and no-show expiry.";
      }
    }

    for (const chip of guidedRuleEls) {
      const ruleId = chip.dataset.guidedRule;
      const isTriggered = guidedTriggered.has(ruleId);
      const isCurrent = ruleId === guidedActiveRuleId;
      chip.classList.toggle("is-triggered", isTriggered);
      chip.classList.toggle("is-current", isCurrent);
      const stateSpan = chip.querySelector(".sim-rule-state");
      if (stateSpan) {
        stateSpan.textContent = isTriggered ? "Demonstrated" : "Pending";
      }
    }
  }

  function renderSavedRunsTable() {
    if (!runsBodyEl) return;
    runsBodyEl.replaceChildren();
    if (runsEmptyEl) {
      runsEmptyEl.hidden = savedRuns.length > 0;
    }

    for (const run of savedRuns) {
      const tr = document.createElement("tr");
      const byTriage = run.metrics && run.metrics.by_triage ? run.metrics.by_triage : {};
      const cells = [
        getScenarioDef(run.scenario).title,
        String(run.seed ?? "--"),
        `${run.simulated_minutes ?? 0}m`,
        String(run.metrics?.total_entries ?? 0),
        fmtWait(byTriage.EMERGENCY?.wait_mean_min),
        fmtWait(byTriage.URGENT?.wait_mean_min),
        fmtWait(byTriage.ROUTINE?.wait_mean_min),
        fmtThroughput(run.metrics?.throughput_per_hour),
        fmtNoShow(run.metrics?.no_show_rate),
        formatLocalDateTime(run.created_at),
      ];
      for (const value of cells) {
        const td = document.createElement("td");
        td.textContent = value;
        tr.appendChild(td);
      }
      runsBodyEl.appendChild(tr);
    }
  }

  function applySnapshot(nextState) {
    state = nextState;
    updateEntryMetaMap(entryMetaMap, state);
    if (typeof onStateSnapshot === "function") {
      onStateSnapshot(state, getSpeedConfig(currentSpeed));
    }

    upsertChartPoint(chartSeries, state);
    syncChartDisplay();
    renderBanner();
    renderTimeline();

    if (guidedActive) {
      const evalRes = evaluateGuidedRules(state, guidedTriggered);
      guidedTriggered = evalRes.triggered;
      if (evalRes.activeRule) {
        guidedActiveRuleId = evalRes.activeRule.id;
      }
      if (!guidedCompleted && evalRes.shouldPause) {
        guidedCompleted = true;
        isPlaying = false;
        stopAutoplayTimer();
      }
    }
    renderGuidedDemo();
    updateControls();
  }

  function setSpeedInternal(speed) {
    const cfg = getSpeedConfig(speed);
    currentSpeed = cfg.multiplier;
    for (const btn of speedBtns) {
      btn.classList.toggle("is-active", Number(btn.dataset.simSpeed) === currentSpeed);
    }
  }

  function scheduleAutoplayTick(targetSessionId, myEpoch) {
    stopAutoplayTimer();
    if (
      !isPlaying ||
      !isSimMode() ||
      !targetSessionId ||
      sessionId !== targetSessionId ||
      !queue.isEpochCurrent(myEpoch) ||
      resetInFlight
    ) {
      return;
    }

    const speedCfg = getSpeedConfig(currentSpeed);
    autoplayTimer = setTimeout(async () => {
      autoplayTimer = null;
      if (
        !isPlaying ||
        !isSimMode() ||
        sessionId !== targetSessionId ||
        !queue.isEpochCurrent(myEpoch) ||
        resetInFlight ||
        queue.isStepInFlight(targetSessionId)
      ) {
        return;
      }

      try {
        const stepPromise = queue.runStep(targetSessionId, () =>
          stepSimSession(targetSessionId, speedCfg.minutes)
        );
        updateControls();
        const res = await stepPromise;
        if (res.skipped) return;
        if (!isSimMode() || sessionId !== targetSessionId || !queue.isEpochCurrent(myEpoch)) {
          return;
        }
        clearError();
        applySnapshot(res.value);
      } catch (err) {
        if (isSimMode() && sessionId === targetSessionId && queue.isEpochCurrent(myEpoch)) {
          showError(formatApiError(err));
          isPlaying = false;
          stopAutoplayTimer();
        }
      } finally {
        updateControls();
        if (
          isPlaying &&
          isSimMode() &&
          sessionId === targetSessionId &&
          queue.isEpochCurrent(myEpoch) &&
          !resetInFlight
        ) {
          scheduleAutoplayTick(targetSessionId, myEpoch);
        }
      }
    }, speedCfg.delayMs);
  }

  async function runScenarioInternal(scenarioId, { guided = false } = {}) {
    if (!isSimMode() || sessionCreateInFlight) return;
    const seedParsed = parseStrictSeed(seedInput ? seedInput.value : "42");
    if (!seedParsed.ok) {
      showError(seedParsed.error);
      return;
    }

    if (guided) {
      setSpeedInternal(20);
    }

    stopAutoplayTimer();
    isPlaying = false;
    const prevSessionId = sessionId;
    const myEpoch = queue.nextEpoch();
    sessionCreateInFlight = true;
    updateControls();

    try {
      await queue.awaitIdle(prevSessionId);
      if (!isSimMode() || !queue.isEpochCurrent(myEpoch)) return;

      clearError();
      sessionId = null;
      state = null;
      selectedDoctorId = null;
      entryMetaMap.clear();
      chartSeries = createChartSeries();
      syncChartDisplay();
      guidedActive = guided;
      guidedTriggered = new Set();
      guidedActiveRuleId = null;
      guidedCompleted = false;
      renderGuidedDemo();
      if (pool) pool.reset();

      const created = await createSimSession({
        scenario: scenarioId,
        seed: seedParsed.value,
        mode: "autoplay",
      });
      if (!isSimMode() || !queue.isEpochCurrent(myEpoch)) return;

      sessionId = created.session_id;
      isPlaying = true;
      clearError();
      applySnapshot(created);

      const def = getScenarioDef(scenarioId);
      if (typeof onCameraPreset === "function") {
        onCameraPreset(def.cameraPreset);
      }
      scheduleAutoplayTick(sessionId, myEpoch);
    } catch (err) {
      if (isSimMode() && queue.isEpochCurrent(myEpoch)) {
        showError(formatApiError(err));
        isPlaying = false;
      }
    } finally {
      sessionCreateInFlight = false;
      updateControls();
    }
  }

  function pause() {
    isPlaying = false;
    stopAutoplayTimer();
    updateControls();
  }

  async function play() {
    if (!sessionId || !isSimMode() || isPlaying || resetInFlight || sessionCreateInFlight) {
      return;
    }
    const targetSessionId = sessionId;
    const myEpoch = queue.getEpoch();
    isPlaying = true;
    updateControls();
    await queue.awaitIdle(targetSessionId);
    if (
      isPlaying &&
      isSimMode() &&
      sessionId === targetSessionId &&
      queue.isEpochCurrent(myEpoch) &&
      !resetInFlight
    ) {
      scheduleAutoplayTick(targetSessionId, myEpoch);
    }
  }

  async function stepOnce() {
    if (
      !sessionId ||
      !isSimMode() ||
      resetInFlight ||
      sessionCreateInFlight ||
      queue.isStepInFlight(sessionId)
    ) {
      return;
    }
    const targetSessionId = sessionId;
    const myEpoch = queue.getEpoch();
    try {
      const stepPromise = queue.runStep(targetSessionId, () =>
        stepSimSession(targetSessionId, 5)
      );
      updateControls();
      const res = await stepPromise;
      if (res.skipped) return;
      if (!isSimMode() || sessionId !== targetSessionId || !queue.isEpochCurrent(myEpoch)) {
        return;
      }
      clearError();
      applySnapshot(res.value);
    } catch (err) {
      if (isSimMode() && sessionId === targetSessionId && queue.isEpochCurrent(myEpoch)) {
        showError(formatApiError(err));
      }
    } finally {
      updateControls();
    }
  }

  async function resetSession() {
    if (!sessionId || !isSimMode() || resetInFlight || sessionCreateInFlight) return;
    const targetSessionId = sessionId;
    stopAutoplayTimer();
    isPlaying = false;
    const myEpoch = queue.nextEpoch();
    resetInFlight = true;
    if (pool) pool.reset();
    updateControls();

    try {
      const resetState = await queue.enqueue(targetSessionId, () =>
        resetSimSession(targetSessionId)
      );
      if (!isSimMode() || sessionId !== targetSessionId || !queue.isEpochCurrent(myEpoch)) {
        return;
      }
      clearError();
      entryMetaMap.clear();
      chartSeries = createChartSeries();
      syncChartDisplay();
      guidedTriggered = new Set();
      guidedActiveRuleId = null;
      guidedCompleted = false;
      applySnapshot(resetState);
    } catch (err) {
      if (isSimMode() && sessionId === targetSessionId && queue.isEpochCurrent(myEpoch)) {
        showError(formatApiError(err));
      }
    } finally {
      resetInFlight = false;
      updateControls();
    }
  }

  async function executeManualAction(actionKey) {
    if (!sessionId || !isSimMode() || resetInFlight || sessionCreateInFlight) return;
    const targetSessionId = sessionId;
    const myEpoch = queue.getEpoch();

    try {
      const actionOut = await queue.enqueue(targetSessionId, async () => {
        if (
          !isSimMode() ||
          sessionId !== targetSessionId ||
          !queue.isEpochCurrent(myEpoch) ||
          resetInFlight
        ) {
          return null;
        }
        const validity = getActionValidity(state, selectedDoctorId);
        let payload = null;
        if (actionKey === "add_emergency" && validity.addEmergency) {
          payload = { action: "add_patient", triage_level: 1 };
        } else if (actionKey === "add_urgent" && validity.addUrgent) {
          payload = { action: "add_patient", triage_level: 2 };
        } else if (actionKey === "add_routine" && validity.addRoutine) {
          payload = { action: "add_patient", triage_level: 3 };
        } else if (actionKey === "add_doctor" && validity.addDoctor) {
          payload = { action: "add_doctor" };
        } else if (actionKey === "remove_doctor" && validity.removeDoctor) {
          payload = { action: "remove_doctor", doctor_id: validity.selectedDoctor.id };
        } else if (actionKey === "call_next" && validity.callNext) {
          payload = { action: "call_next", doctor_id: validity.selectedDoctor.id };
        } else if (actionKey === "start" && validity.start) {
          payload = { action: "start", entry_id: validity.selectedDoctor.current_entry.id };
        } else if (actionKey === "complete" && validity.complete) {
          payload = { action: "complete", entry_id: validity.selectedDoctor.current_entry.id };
        } else if (actionKey === "no_show" && validity.noShow) {
          payload = { action: "no_show", entry_id: validity.selectedDoctor.current_entry.id };
        }
        if (!payload) return null;
        return runSimAction(targetSessionId, payload);
      });

      if (!actionOut) return;
      if (!isSimMode() || sessionId !== targetSessionId || !queue.isEpochCurrent(myEpoch)) {
        return;
      }
      if (actionOut.entry && actionOut.entry.id != null) {
        entryMetaMap.set(actionOut.entry.id, {
          ticket_code: actionOut.entry.ticket_code,
          triage_level: actionOut.entry.triage_level,
          arrived_at: actionOut.entry.arrived_at || null,
        });
      }
      clearError();
      applySnapshot(actionOut.state);
    } catch (err) {
      if (isSimMode() && sessionId === targetSessionId && queue.isEpochCurrent(myEpoch)) {
        showError(formatApiError(err));
      }
    }
  }

  async function saveRun() {
    if (!sessionId || !isSimMode() || saveInFlight || resetInFlight || sessionCreateInFlight) {
      return;
    }
    const targetSessionId = sessionId;
    const myEpoch = queue.getEpoch();
    saveInFlight = true;
    updateControls();

    try {
      const savedRun = await queue.enqueue(targetSessionId, () =>
        saveSimRun(targetSessionId)
      );
      if (!isSimMode() || !queue.isEpochCurrent(myEpoch)) return;
      savedRuns = mergeSavedRuns([savedRun], savedRuns);
      persistSavedRunsToStorage(safeStorage(), savedRuns);
      renderSavedRunsTable();
      clearError();
    } catch (err) {
      if (isSimMode() && queue.isEpochCurrent(myEpoch)) {
        showError(formatApiError(err));
      }
    } finally {
      saveInFlight = false;
      updateControls();
    }
  }

  async function syncRunsFromServer() {
    if (!isSimMode()) return;
    try {
      const serverRuns = await listSimRuns({ limit: 50 });
      if (!isSimMode()) return;
      savedRuns = mergeSavedRuns(serverRuns, savedRuns);
      persistSavedRunsToStorage(safeStorage(), savedRuns);
      renderSavedRunsTable();
    } catch (err) {
      if (isSimMode()) {
        showError(formatApiError(err));
      }
    }
  }

  async function enterSimMode() {
    if (bannerEl) bannerEl.hidden = false;
    if (panelEl) panelEl.hidden = false;
    clearError();
    renderBanner();
    renderTimeline();
    renderGuidedDemo();
    renderSavedRunsTable();
    syncChartDisplay();
    updateControls();
    if (state && typeof onStateSnapshot === "function") {
      onStateSnapshot(state, getSpeedConfig(currentSpeed));
    } else if (pool) {
      pool.reset();
    }
    await syncRunsFromServer();
  }

  function exitSimMode() {
    queue.nextEpoch();
    isPlaying = false;
    stopAutoplayTimer();
    if (bannerEl) bannerEl.hidden = true;
    if (panelEl) panelEl.hidden = true;
    if (guidedBannerEl) guidedBannerEl.hidden = true;
    updateControls();
  }

  // Wire UI listeners
  if (panelToggleBtn && panelEl && panelBodyEl) {
    panelToggleBtn.addEventListener("click", () => {
      const collapsed = panelEl.classList.toggle("is-collapsed");
      panelBodyEl.hidden = collapsed;
      panelToggleBtn.setAttribute("aria-expanded", String(!collapsed));
      panelToggleBtn.textContent = collapsed ? "Expand" : "Collapse";
    });
  }

  for (const btn of runScenarioBtns) {
    btn.addEventListener("click", () => {
      const scenarioId = btn.dataset.runScenario;
      if (scenarioId) runScenarioInternal(scenarioId, { guided: false });
    });
  }

  if (guidedDemoBtn) {
    guidedDemoBtn.addEventListener("click", () => {
      runScenarioInternal("full_day", { guided: true });
    });
  }

  for (const btn of speedBtns) {
    btn.addEventListener("click", () => {
      setSpeedInternal(Number(btn.dataset.simSpeed));
      if (isPlaying && sessionId && isSimMode() && !queue.isStepInFlight(sessionId)) {
        scheduleAutoplayTick(sessionId, queue.getEpoch());
      }
    });
  }

  if (playBtn) playBtn.addEventListener("click", () => play());
  if (pauseBtn) pauseBtn.addEventListener("click", () => pause());
  if (stepBtn) stepBtn.addEventListener("click", () => stepOnce());
  if (resetBtn) resetBtn.addEventListener("click", () => resetSession());
  if (saveRunBtn) saveRunBtn.addEventListener("click", () => saveRun());

  if (doctorSelect) {
    doctorSelect.addEventListener("change", () => {
      const parsed = Number.parseInt(doctorSelect.value, 10);
      selectedDoctorId = Number.isFinite(parsed) ? parsed : null;
      updateControls();
    });
  }

  if (addEmergencyBtn) addEmergencyBtn.addEventListener("click", () => executeManualAction("add_emergency"));
  if (addUrgentBtn) addUrgentBtn.addEventListener("click", () => executeManualAction("add_urgent"));
  if (addRoutineBtn) addRoutineBtn.addEventListener("click", () => executeManualAction("add_routine"));
  if (addDoctorBtn) addDoctorBtn.addEventListener("click", () => executeManualAction("add_doctor"));
  if (removeDoctorBtn) removeDoctorBtn.addEventListener("click", () => executeManualAction("remove_doctor"));
  if (callNextBtn) callNextBtn.addEventListener("click", () => executeManualAction("call_next"));
  if (startBtn) startBtn.addEventListener("click", () => executeManualAction("start"));
  if (completeBtn) completeBtn.addEventListener("click", () => executeManualAction("complete"));
  if (noShowBtn) noShowBtn.addEventListener("click", () => executeManualAction("no_show"));

  // Initial synchronous hydration from localStorage only (no /api/sim/runs call in Live mode).
  renderSavedRunsTable();
  updateControls();

  return {
    enterSimMode,
    exitSimMode,
    runScenario: (scenarioId) => runScenarioInternal(scenarioId, { guided: false }),
    startGuidedDemo: () => runScenarioInternal("full_day", { guided: true }),
    play,
    pause,
    stepOnce,
    resetSession,
    saveRun,
  };
}
