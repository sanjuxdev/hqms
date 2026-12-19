import { fetchLiveState, connectLiveStream } from "/static/js/api.js";
import { createClinicScene, CAMERA_PRESETS } from "/static/js/scene.js";
import { PatientPool } from "/static/js/patients.js";
import { animateCameraTo } from "/static/js/animation.js";
import { createSimulationPanel } from "/static/js/sim_panel.js";

const canvas = document.getElementById("clinic-canvas");
const fallbackSection = document.getElementById("fallback-2d");
const fallbackList = document.getElementById("fallback-list");

const statWaiting = document.getElementById("stat-waiting");
const statServing = document.getElementById("stat-serving");
const statAvgWait = document.getElementById("stat-avg-wait");

const modeLiveBtn = document.getElementById("mode-live");
const modeSimBtn = document.getElementById("mode-sim");
const presetButtons = document.querySelectorAll("[data-preset]");

let mode = "live";
let rafId = null;
let isPaused = false;

const sceneCtx = createClinicScene(canvas);
const pool = sceneCtx ? new PatientPool(sceneCtx.scene) : null;

function applyCameraPreset(presetName, duration = 1.1) {
  const targetName = CAMERA_PRESETS[presetName] ? presetName : "overview";
  presetButtons.forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.preset === targetName);
  });
  if (!sceneCtx) return;
  const preset = CAMERA_PRESETS[targetName];
  animateCameraTo(sceneCtx.camera, sceneCtx.controls, preset, duration);
}

if (!sceneCtx) {
  canvas.hidden = true;
  fallbackSection.hidden = false;
} else {
  applyCameraPreset("overview", 1.4);
}

function renderFallbackList(waiting, doctors) {
  if (!fallbackSection || fallbackSection.hidden) return;
  fallbackList.replaceChildren();
  for (const entry of waiting) {
    const li = document.createElement("li");
    li.className = "fallback-ticket";
    const code = document.createElement("span");
    code.textContent = entry.ticket_code;
    const status = document.createElement("span");
    status.textContent = "WAITING";
    li.append(code, status);
    fallbackList.appendChild(li);
  }
  for (const doc of doctors) {
    if (!doc.current_entry) continue;
    const li = document.createElement("li");
    li.className = "fallback-ticket";
    const code = document.createElement("span");
    code.textContent = doc.current_entry.ticket_code;
    const status = document.createElement("span");
    status.textContent = doc.name;
    li.append(code, status);
    fallbackList.appendChild(li);
  }
}

function updateCounters(waiting, doctors, stats) {
  const servingCount = doctors.filter((d) => d.current_entry !== null).length;
  statWaiting.textContent = String(waiting.length);
  statServing.textContent = String(servingCount);

  let avgWait = "--";
  if (stats && stats.by_triage) {
    const means = Object.values(stats.by_triage)
      .map((t) => t.wait_mean_min)
      .filter((v) => typeof v === "number");
    if (means.length > 0) {
      const mean = means.reduce((a, b) => a + b, 0) / means.length;
      avgWait = `${mean.toFixed(1)}m`;
    }
  }
  statAvgWait.textContent = avgWait;
}

const simPanel = createSimulationPanel({
  pool,
  isSimMode: () => mode === "sim",
  onCameraPreset: (presetName) => applyCameraPreset(presetName),
  onStateSnapshot: (simState, speedCfg) => {
    if (mode !== "sim" || !simState) return;
    const waiting = simState.waiting || [];
    const doctors = simState.doctors || [];
    updateCounters(waiting, doctors, simState.metrics || null);
    if (pool) {
      pool.sync(waiting, doctors, {
        speedMultiplier: speedCfg.multiplier,
        moveDuration: speedCfg.moveDuration,
        fadeDuration: speedCfg.fadeDuration,
      });
    }
    renderFallbackList(waiting, doctors);
  },
});

async function refreshLive() {
  if (mode !== "live") return;
  try {
    const { waiting, doctors, stats } = await fetchLiveState();
    if (mode !== "live") return;
    updateCounters(waiting, doctors, stats);
    if (pool) pool.sync(waiting, doctors);
    renderFallbackList(waiting, doctors);
  } catch {
    // Keep last rendered state on transient network errors.
  }
}

function renderLoop() {
  if (!sceneCtx || isPaused) return;
  sceneCtx.controls.update();
  sceneCtx.renderer.render(sceneCtx.scene, sceneCtx.camera);
  rafId = requestAnimationFrame(renderLoop);
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    isPaused = true;
    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = null;
  } else {
    isPaused = false;
    if (sceneCtx && rafId === null) renderLoop();
  }
});

modeLiveBtn.addEventListener("click", () => {
  if (mode === "live") {
    refreshLive();
    return;
  }
  mode = "live";
  modeLiveBtn.classList.add("is-active");
  modeSimBtn.classList.remove("is-active");
  document.body.classList.remove("is-sim-mode");
  simPanel.exitSimMode();
  if (pool) pool.reset();
  refreshLive();
});

modeSimBtn.addEventListener("click", () => {
  if (mode === "sim") return;
  mode = "sim";
  modeSimBtn.classList.add("is-active");
  modeLiveBtn.classList.remove("is-active");
  document.body.classList.add("is-sim-mode");
  if (pool) pool.reset();
  simPanel.enterSimMode();
});

presetButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    applyCameraPreset(btn.dataset.preset);
  });
});

refreshLive();
connectLiveStream(() => {
  if (mode === "live") refreshLive();
});
setInterval(() => {
  if (!document.hidden && mode === "live") refreshLive();
}, 4000);

if (sceneCtx) renderLoop();
