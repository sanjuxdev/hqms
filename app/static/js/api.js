export class SimApiError extends Error {
  constructor(message, { status = 0, code = "UNKNOWN_ERROR", details = null } = {}) {
    super(message);
    this.name = "SimApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function parseErrorResponse(res) {
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  if (payload && typeof payload === "object") {
    if (payload.error && typeof payload.error === "object") {
      const code = typeof payload.error.code === "string" ? payload.error.code : `HTTP_${res.status}`;
      const message =
        typeof payload.error.message === "string" && payload.error.message.trim()
          ? payload.error.message
          : `Request failed with status ${res.status}`;
      return new SimApiError(message, { status: res.status, code, details: payload });
    }
    if (typeof payload.detail === "string" && payload.detail.trim()) {
      const code = res.status === 404 ? "DEV_DISABLED_OR_NOT_FOUND" : `HTTP_${res.status}`;
      return new SimApiError(payload.detail, { status: res.status, code, details: payload });
    }
    if (Array.isArray(payload.detail) && payload.detail.length > 0) {
      const first = payload.detail[0];
      const msg =
        first && typeof first.msg === "string"
          ? first.msg
          : `Validation failed (${res.status})`;
      return new SimApiError(msg, {
        status: res.status,
        code: "VALIDATION_ERROR",
        details: payload,
      });
    }
  }

  return new SimApiError(`Simulation request failed (${res.status})`, {
    status: res.status,
    code: `HTTP_${res.status}`,
    details: payload,
  });
}

function readCookie(name) {
  if (typeof document === "undefined" || typeof document.cookie !== "string") {
    return null;
  }
  const match = document.cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  if (!match) return null;
  try {
    return decodeURIComponent(match.slice(name.length + 1));
  } catch {
    return match.slice(name.length + 1);
  }
}

async function simRequest(url, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };
  if (method !== "GET" && method !== "HEAD") {
    const csrf = readCookie("hqms_csrf");
    if (csrf) {
      headers["X-CSRF-Token"] = csrf;
    }
  }

  let res;
  try {
    res = await fetch(url, {
      ...options,
      method,
      headers,
      credentials: "same-origin",
    });
  } catch (err) {
    throw new SimApiError(
      err && err.message ? `Network error: ${err.message}` : "Network error contacting simulation API",
      { status: 0, code: "NETWORK_ERROR" }
    );
  }

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  return res.json();
}

export async function fetchLiveState() {
  const [queueRes, doctorsRes, statsRes] = await Promise.all([
    fetch("/api/queue"),
    fetch("/api/doctors"),
    fetch("/api/stats/summary"),
  ]);
  if (!queueRes.ok || !doctorsRes.ok) {
    throw new Error("Failed to load live queue state");
  }
  const waiting = await queueRes.json();
  const doctors = await doctorsRes.json();
  const stats = statsRes.ok ? await statsRes.json() : null;
  return { waiting, doctors, stats };
}

export function connectLiveStream(onEvent) {
  if (typeof EventSource === "undefined") return null;
  const source = new EventSource("/api/stream");
  source.onmessage = () => onEvent();
  source.onerror = () => {
    // Browser EventSource reconnects automatically.
  };
  return source;
}

export async function createSimSession({ scenario = "opd_day", seed = 42, mode = "autoplay" } = {}) {
  return simRequest("/api/sim/sessions", {
    method: "POST",
    body: JSON.stringify({ scenario, seed, mode }),
  });
}

export async function getSimSession(sessionId) {
  return simRequest(`/api/sim/sessions/${encodeURIComponent(sessionId)}`, {
    method: "GET",
  });
}

export async function setSimMode(sessionId, mode) {
  return simRequest(`/api/sim/sessions/${encodeURIComponent(sessionId)}/mode`, {
    method: "POST",
    body: JSON.stringify({ mode }),
  });
}

export async function stepSimSession(sessionId, minutes) {
  return simRequest(`/api/sim/sessions/${encodeURIComponent(sessionId)}/step`, {
    method: "POST",
    body: JSON.stringify({ minutes }),
  });
}

export async function runSimAction(sessionId, payload) {
  return simRequest(`/api/sim/sessions/${encodeURIComponent(sessionId)}/actions`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function resetSimSession(sessionId) {
  return simRequest(`/api/sim/sessions/${encodeURIComponent(sessionId)}/reset`, {
    method: "POST",
    body: "{}",
  });
}

export async function saveSimRun(sessionId) {
  return simRequest(`/api/sim/sessions/${encodeURIComponent(sessionId)}/save`, {
    method: "POST",
    body: "{}",
  });
}

export async function listSimRuns({ scenario = null, limit = 50 } = {}) {
  const params = new URLSearchParams();
  if (scenario) params.set("scenario", scenario);
  if (typeof limit === "number") params.set("limit", String(limit));
  const query = params.toString();
  return simRequest(`/api/sim/runs${query ? `?${query}` : ""}`, {
    method: "GET",
  });
}

export async function createOrStepSim(sessionId) {
  if (!sessionId) {
    const data = await createSimSession({ scenario: "opd_day", seed: 42, mode: "autoplay" });
    return { sessionId: data.session_id, state: data };
  }
  const state = await stepSimSession(sessionId, 5);
  return { sessionId, state };
}
