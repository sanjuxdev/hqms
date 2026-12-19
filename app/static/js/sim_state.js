export const SAVED_RUNS_STORAGE_KEY = "hqms.sim.savedRuns.v1";

export const SCENARIO_DEFS = Object.freeze([
  Object.freeze({
    id: "opd_day",
    title: "OPD Day",
    summary: "3 active doctors, steady arrivals, 5% no-show, 8–15m service.",
    cameraPreset: "overview",
  }),
  Object.freeze({
    id: "surge",
    title: "Emergency Surge",
    summary: "3 active doctors with an Emergency burst (1–2/min) at t=21..30.",
    cameraPreset: "waiting",
  }),
  Object.freeze({
    id: "staffing",
    title: "Staffing Breaks",
    summary: "3 doctors with staggered breaks for Doctor 2 and Doctor 3.",
    cameraPreset: "doctors",
  }),
  Object.freeze({
    id: "no_show_aging",
    title: "No-Show & Aging",
    summary: "2 doctors, routine-heavy arrivals, 40% no-show, 60m priority aging.",
    cameraPreset: "waiting",
  }),
  Object.freeze({
    id: "full_day",
    title: "Full Day",
    summary: "240+ min clinic day combining steady OPD, surge, breaks, and aging.",
    cameraPreset: "overview",
  }),
]);

const SCENARIO_BY_ID = new Map(SCENARIO_DEFS.map((def) => [def.id, def]));

export function getScenarioDef(scenarioId) {
  return SCENARIO_BY_ID.get(scenarioId) || SCENARIO_DEFS[0];
}

export const SPEED_CONFIGS = Object.freeze({
  1: Object.freeze({
    multiplier: 1,
    minutes: 1,
    delayMs: 1000,
    moveDuration: 0.75,
    fadeDuration: 0.5,
  }),
  5: Object.freeze({
    multiplier: 5,
    minutes: 1,
    delayMs: 200,
    moveDuration: 0.25,
    fadeDuration: 0.18,
  }),
  20: Object.freeze({
    multiplier: 20,
    minutes: 5,
    delayMs: 250,
    moveDuration: 0.1,
    fadeDuration: 0.1,
  }),
});

export function getSpeedConfig(speed) {
  return SPEED_CONFIGS[Number(speed)] || SPEED_CONFIGS[1];
}

export const MIN_SEED = -2147483648;
export const MAX_SEED = 2147483647;

export function parseStrictSeed(raw) {
  const trimmed = String(raw ?? "").trim();
  if (!/^-?\d+$/.test(trimmed)) {
    return {
      ok: false,
      error: "Seed must be a whole integer between -2147483648 and 2147483647.",
    };
  }
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < MIN_SEED || num > MAX_SEED) {
    return {
      ok: false,
      error: "Seed must be a 32-bit signed integer (-2147483648 to 2147483647).",
    };
  }
  return {
    ok: true,
    value: Object.is(num, -0) ? 0 : num,
  };
}

export function getActionValidity(state, selectedDoctorId = null) {
  const hasSession = Boolean(state && state.session_id);
  const doctors = hasSession && Array.isArray(state.doctors) ? state.doctors : [];
  const waiting = hasSession && Array.isArray(state.waiting) ? state.waiting : [];

  let selectedDoctor = null;
  if (hasSession && doctors.length > 0) {
    selectedDoctor =
      doctors.find((doc) => doc.id === selectedDoctorId) || doctors[0] || null;
  }

  const currentEntry = selectedDoctor ? selectedDoctor.current_entry || null : null;
  const isActiveDoctor = Boolean(selectedDoctor && selectedDoctor.is_active);

  return {
    hasSession,
    selectedDoctor,
    addEmergency: hasSession,
    addUrgent: hasSession,
    addRoutine: hasSession,
    addDoctor: hasSession,
    removeDoctor: Boolean(hasSession && isActiveDoctor),
    callNext: Boolean(
      hasSession && isActiveDoctor && currentEntry === null && waiting.length > 0
    ),
    start: Boolean(
      hasSession && currentEntry !== null && currentEntry.status === "CALLED"
    ),
    complete: Boolean(
      hasSession && currentEntry !== null && currentEntry.status === "IN_SERVICE"
    ),
    noShow: Boolean(
      hasSession && currentEntry !== null && currentEntry.status === "CALLED"
    ),
  };
}

export function createSessionQueue() {
  let epoch = 0;
  const sessionTails = new Map();
  const stepInFlightBySession = new Map();

  function enqueue(sessionId, fn) {
    const key = sessionId || "__default__";
    const prior = sessionTails.get(key) || Promise.resolve();
    const runPromise = prior.then(() => fn());
    const safeTail = runPromise.catch(() => {});
    sessionTails.set(key, safeTail);
    safeTail.finally(() => {
      if (sessionTails.get(key) === safeTail) {
        sessionTails.delete(key);
      }
    });
    return runPromise;
  }

  function isStepInFlight(sessionId = null) {
    if (sessionId) {
      return Boolean(stepInFlightBySession.get(sessionId));
    }
    for (const active of stepInFlightBySession.values()) {
      if (active) return true;
    }
    return false;
  }

  function runStep(sessionId, fn) {
    const key = sessionId || "__default__";
    if (stepInFlightBySession.get(key)) {
      return Promise.resolve({ skipped: true, value: undefined });
    }
    stepInFlightBySession.set(key, true);
    const stepPromise = enqueue(key, async () => {
      const value = await fn();
      return { skipped: false, value };
    });
    const clearStep = () => {
      stepInFlightBySession.delete(key);
    };
    // Handle both settle paths: .finally() would re-throw the rejection into an
    // unobserved promise and surface as an unhandledRejection.
    stepPromise.then(clearStep, clearStep);
    return stepPromise;
  }

  function awaitIdle(sessionId) {
    const key = sessionId || "__default__";
    return sessionTails.get(key) || Promise.resolve();
  }

  function nextEpoch() {
    epoch += 1;
    return epoch;
  }

  function getEpoch() {
    return epoch;
  }

  function isEpochCurrent(candidateEpoch) {
    return candidateEpoch === epoch;
  }

  return {
    enqueue,
    runStep,
    isStepInFlight,
    awaitIdle,
    nextEpoch,
    getEpoch,
    isEpochCurrent,
  };
}

export const GUIDED_RULES = Object.freeze([
  Object.freeze({
    id: "atomic_calling",
    title: "Atomic calling",
    caption:
      "Each free active doctor atomically claims at most one waiting ticket; busy or off-duty doctors never double-claim.",
  }),
  Object.freeze({
    id: "fifo",
    title: "FIFO",
    caption:
      "Within the same triage tier, earlier arrivals are served strictly first-in, first-out.",
  }),
  Object.freeze({
    id: "priority_order",
    title: "Priority order",
    caption:
      "Higher-urgency Emergency cases jump ahead of Urgent and Routine queues.",
  }),
  Object.freeze({
    id: "aging",
    title: "Aging",
    caption:
      "Long-waiting patients are promoted one triage tier per 60 minutes so routine waits never starve.",
  }),
  Object.freeze({
    id: "no_show_expiry",
    title: "No-show expiry",
    caption:
      "Called patients who do not start within the 10-minute grace window expire to NO_SHOW, freeing the doctor.",
  }),
]);

function parseTimeMs(isoString) {
  if (!isoString) return NaN;
  const ms = Date.parse(isoString);
  return Number.isFinite(ms) ? ms : NaN;
}

export function evaluateGuidedRules(state, prevTriggeredSet = null) {
  const triggered = new Set(prevTriggeredSet || []);
  if (!state) {
    return {
      triggered,
      newlyTriggered: [],
      activeRule: null,
      shouldPause: false,
    };
  }

  const events = Array.isArray(state.events) ? state.events : [];
  const waiting = Array.isArray(state.waiting) ? state.waiting : [];
  const activeEntries = Array.isArray(state.active_entries) ? state.active_entries : [];
  const elapsedMinutes = Number(state.elapsed_minutes ?? 0);
  const virtualTimeMs = parseTimeMs(state.virtual_time);
  const metrics = state.metrics || {};

  const checks = {
    atomic_calling: () =>
      events.some((e) => e.event_type === "CALLED") || activeEntries.length > 0,

    fifo: () => {
      const countsByTriage = new Map();
      for (const entry of waiting) {
        const level = entry.triage_level;
        countsByTriage.set(level, (countsByTriage.get(level) || 0) + 1);
      }
      for (const entry of activeEntries) {
        const level = entry.triage_level;
        countsByTriage.set(level, (countsByTriage.get(level) || 0) + 1);
      }
      for (const count of countsByTriage.values()) {
        if (count >= 2) return true;
      }
      return (
        elapsedMinutes >= 10 &&
        (events.some((e) => e.event_type === "ARRIVED" || e.event_type === "CALLED") ||
          Number(metrics.total_entries ?? 0) >= 2)
      );
    },

    priority_order: () => {
      const emergencyIdx = waiting.findIndex((e) => e.triage_level === 1);
      const lowerIdx = waiting.findIndex(
        (e) => e.triage_level === 2 || e.triage_level === 3
      );
      if (emergencyIdx !== -1 && lowerIdx !== -1 && emergencyIdx < lowerIdx) {
        return true;
      }
      if (emergencyIdx !== -1) {
        return true;
      }
      return state.scenario === "full_day" && elapsedMinutes >= 41;
    },

    aging: () => {
      if (Number.isFinite(virtualTimeMs)) {
        for (const entry of waiting) {
          const arrivedMs = parseTimeMs(entry.arrived_at);
          if (Number.isFinite(arrivedMs) && (virtualTimeMs - arrivedMs) / 60000 >= 60) {
            return true;
          }
        }
      }
      for (const entry of activeEntries) {
        if (entry.triage_level === 3) {
          const arrivedMs = parseTimeMs(entry.arrived_at);
          const calledMs = parseTimeMs(entry.called_at);
          if (
            Number.isFinite(arrivedMs) &&
            Number.isFinite(calledMs) &&
            (calledMs - arrivedMs) / 60000 >= 60
          ) {
            return true;
          }
        }
      }
      return state.scenario === "full_day" && elapsedMinutes >= 136;
    },

    no_show_expiry: () =>
      events.some((e) => e.event_type === "NO_SHOW") ||
      Number(metrics.no_show_rate ?? 0) > 0,
  };

  const newlyTriggered = [];
  for (const rule of GUIDED_RULES) {
    if (!triggered.has(rule.id) && checks[rule.id]()) {
      triggered.add(rule.id);
      newlyTriggered.push(rule.id);
    }
  }

  let activeRule = null;
  if (newlyTriggered.length > 0) {
    const latestId = newlyTriggered[newlyTriggered.length - 1];
    activeRule = GUIDED_RULES.find((r) => r.id === latestId) || null;
  } else {
    for (let i = GUIDED_RULES.length - 1; i >= 0; i -= 1) {
      if (triggered.has(GUIDED_RULES[i].id)) {
        activeRule = GUIDED_RULES[i];
        break;
      }
    }
  }

  return {
    triggered,
    newlyTriggered,
    activeRule,
    shouldPause: elapsedMinutes >= 240,
  };
}

export function loadSavedRunsFromStorage(storage) {
  if (!storage || typeof storage.getItem !== "function") return [];
  try {
    const raw = storage.getItem(SAVED_RUNS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && typeof item === "object" && item.id != null);
  } catch {
    return [];
  }
}

export function persistSavedRunsToStorage(storage, runs) {
  if (!storage || typeof storage.setItem !== "function") return false;
  try {
    const safeRuns = Array.isArray(runs) ? runs : [];
    storage.setItem(SAVED_RUNS_STORAGE_KEY, JSON.stringify(safeRuns));
    return true;
  } catch {
    return false;
  }
}

export function mergeSavedRuns(serverRuns, localRuns) {
  const byId = new Map();
  if (Array.isArray(localRuns)) {
    for (const run of localRuns) {
      if (run && run.id != null) {
        byId.set(String(run.id), run);
      }
    }
  }
  if (Array.isArray(serverRuns)) {
    for (const run of serverRuns) {
      if (run && run.id != null) {
        byId.set(String(run.id), run);
      }
    }
  }
  return Array.from(byId.values()).sort((a, b) => {
    const numA = Number(a.id);
    const numB = Number(b.id);
    if (Number.isFinite(numA) && Number.isFinite(numB) && numA !== numB) {
      return numB - numA;
    }
    const timeA = parseTimeMs(a.created_at);
    const timeB = parseTimeMs(b.created_at);
    if (Number.isFinite(timeA) && Number.isFinite(timeB) && timeA !== timeB) {
      return timeB - timeA;
    }
    return String(b.id).localeCompare(String(a.id));
  });
}

export function createChartSeries() {
  return {
    labels: [],
    emergency: [],
    urgent: [],
    routine: [],
  };
}

export function upsertChartPoint(series, state) {
  if (!series || !state) return series;
  const elapsed = Number(state.elapsed_minutes ?? 0);
  const label = `${elapsed}m`;
  const byTriage = state.metrics && state.metrics.by_triage ? state.metrics.by_triage : {};
  const eVal =
    typeof byTriage.EMERGENCY?.wait_mean_min === "number"
      ? byTriage.EMERGENCY.wait_mean_min
      : null;
  const uVal =
    typeof byTriage.URGENT?.wait_mean_min === "number"
      ? byTriage.URGENT.wait_mean_min
      : null;
  const rVal =
    typeof byTriage.ROUTINE?.wait_mean_min === "number"
      ? byTriage.ROUTINE.wait_mean_min
      : null;

  const lastIdx = series.labels.length - 1;
  if (lastIdx >= 0 && series.labels[lastIdx] === label) {
    series.emergency[lastIdx] = eVal;
    series.urgent[lastIdx] = uVal;
    series.routine[lastIdx] = rVal;
    return series;
  }

  if (lastIdx >= 0) {
    const lastElapsed = Number.parseInt(series.labels[lastIdx], 10);
    if (Number.isFinite(lastElapsed) && elapsed < lastElapsed) {
      return series;
    }
  }

  series.labels.push(label);
  series.emergency.push(eVal);
  series.urgent.push(uVal);
  series.routine.push(rVal);
  return series;
}

export function formatVirtualClockUtc(isoString) {
  const ms = parseTimeMs(isoString);
  if (!Number.isFinite(ms)) return "--:-- UTC";
  const d = new Date(ms);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm} UTC`;
}

export function formatLocalDateTime(isoString) {
  const ms = parseTimeMs(isoString);
  if (!Number.isFinite(ms)) return "--";
  const d = new Date(ms);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day} ${hh}:${mm}`;
}

export function updateEntryMetaMap(map, state) {
  if (!map || !state) return map;
  const recordEntry = (entry) => {
    if (!entry || entry.id == null) return;
    map.set(entry.id, {
      ticket_code: entry.ticket_code,
      triage_level: entry.triage_level,
      arrived_at: entry.arrived_at || null,
    });
  };

  if (Array.isArray(state.waiting)) {
    state.waiting.forEach(recordEntry);
  }
  if (Array.isArray(state.active_entries)) {
    state.active_entries.forEach(recordEntry);
  }
  if (Array.isArray(state.doctors)) {
    for (const doc of state.doctors) {
      if (doc && doc.current_entry) {
        recordEntry(doc.current_entry);
      }
    }
  }
  return map;
}
