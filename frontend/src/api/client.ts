/** Same-origin API client: error envelopes, CSRF header, and 401 signalling. */

import type {
  ApiErrorBody,
  AuthUser,
  DoctorRow,
  EventRow,
  HourlyPoint,
  MetricsSummary,
  AuthEventRow,
  DoctorAdminRow,
  DemoAccounts,
  Page,
  PatientGender,
  QueueEntryDetail,
  QueueEntryRow,
  SessionRow,
  Settings,
  Snapshot,
  UserRow,
} from "./types";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(message: string, status = 0, code = "UNKNOWN_ERROR", details: unknown = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
}

/** True when the readable CSRF cookie hints that a session may exist. */
export function hasSessionCookie(): boolean {
  return readCookie("hqms_csrf") !== null;
}

async function toApiError(response: Response): Promise<ApiError> {
  let body: ApiErrorBody | null = null;
  try {
    body = (await response.json()) as ApiErrorBody;
  } catch {
    body = null;
  }
  if (body?.error && typeof body.error === "object") {
    return new ApiError(
      body.error.message || `Request failed (${response.status})`,
      response.status,
      body.error.code || `HTTP_${response.status}`,
      body.error.details ?? body,
    );
  }
  if (typeof body?.detail === "string") {
    return new ApiError(body.detail, response.status, `HTTP_${response.status}`, body);
  }
  return new ApiError(`Request failed (${response.status})`, response.status, `HTTP_${response.status}`);
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (method !== "GET" && method !== "HEAD") {
    const csrf = readCookie("hqms_csrf");
    if (csrf) headers.set("X-CSRF-Token", csrf);
  }

  let response: Response;
  try {
    response = await fetch(`/api${path}`, { ...init, method, headers, credentials: "same-origin" });
  } catch {
    throw new ApiError("Network error. Check your connection.", 0, "NETWORK_ERROR");
  }

  // The initial /auth/me probe fails for every anonymous visitor; only report
  // 401s from real data/action calls so the login page does not claim expiry.
  if (response.status === 401 && path !== "/auth/me" && typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("hqms:unauthorized"));
  }

  if (!response.ok) throw await toApiError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export interface LoginPayload {
  email?: string;
  username?: string;
  password: string;
}

export const api = {
  me: () => request<AuthUser>("/auth/me"),
  login: (payload: LoginPayload) =>
    request<AuthUser>("/auth/login", { method: "POST", body: JSON.stringify(payload) }),
  createPatientAccount: (payload: { username: string; password: string }) =>
    request<AuthUser>("/auth/register", { method: "POST", body: JSON.stringify(payload) }),
  logout: () => request<void>("/auth/logout", { method: "POST", body: "{}" }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<void>("/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
    }),
  sessions: () => request<SessionRow[]>("/auth/sessions"),
  demoAccounts: () => request<DemoAccounts>("/auth/demo-accounts"),  revokeSession: (sessionId: string) =>
    request<void>(`/auth/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" }),

  queue: () => request<QueueEntryRow[]>("/queue"),
  registerPatient: (triageLevel: number, gender: PatientGender = "OTHER") =>
    request<QueueEntryRow>("/patients", {
      method: "POST",
      body: JSON.stringify({ triage_level: triageLevel, gender, auto_route: true }),
    }),
  callNext: (doctorId: number) =>
    request<QueueEntryRow>("/queue/call-next", {
      method: "POST",
      body: JSON.stringify({ doctor_id: doctorId }),
    }),
  startEntry: (entryId: number) =>
    request<QueueEntryRow>(`/queue/${entryId}/start`, { method: "POST", body: "{}" }),
  completeEntry: (entryId: number) =>
    request<QueueEntryRow>(`/queue/${entryId}/complete`, { method: "POST", body: "{}" }),
  noShowEntry: (entryId: number) =>
    request<QueueEntryRow>(`/queue/${entryId}/no-show`, { method: "POST", body: "{}" }),
  cancelEntry: (entryId: number) =>
    request<QueueEntryRow>(`/queue/${entryId}/cancel`, { method: "POST", body: "{}" }),
  overridePriority: (entryId: number, triageLevel: number) =>
    request<QueueEntryRow>(`/queue/${entryId}/priority`, {
      method: "PATCH",
      body: JSON.stringify({ triage_level: triageLevel }),
    }),
  queueEntries: (query = "") => request<Page<QueueEntryRow>>(`/queue/entries${query}`),
  entryDetail: (entryId: number) => request<QueueEntryDetail>(`/queue/entries/${entryId}`),
  snapshot: () => request<Snapshot>("/queue/snapshot"),
  autoSimScenario: (scenario?: string) =>
    request<import("./types").AutoSimScenario>(
      scenario ? `/queue/auto-sim/scenario?scenario=${encodeURIComponent(scenario)}` : "/queue/auto-sim/scenario",
    ),
  autoSimStep: (
    sessionId: string,
    stepIndex: number,
    scenario?: string,
    floor?: number | null,
  ) =>
    request<import("./types").AutoSimStepResult>("/queue/auto-sim/step", {
      method: "POST",
      body: JSON.stringify({
        session_id: sessionId,
        step_index: stepIndex,
        ...(scenario ? { scenario } : {}),
        ...(typeof floor === "number" ? { floor } : {}),
      }),
    }),
  autoSimReset: () =>
    request<{ cleared: number }>("/queue/auto-sim/reset", {
      method: "POST",
      body: "{}",
    }),
  doctors: () => request<DoctorRow[]>("/doctors"),
  doctorDirectory: () => request<import("./types").DoctorDirectoryRow[]>("/doctors/directory"),
  summary: (query = "") => request<MetricsSummary>(`/stats/summary${query}`),
  hourly: (query = "") => request<HourlyPoint[]>(`/stats/hourly${query}`),
  events: (limit = 100) => request<EventRow[]>(`/events?limit=${limit}`),
  queueAudit: (query = "") => request<Page<EventRow>>(`/audit/queue-events${query}`),
  authEvents: (query = "") => request<Page<AuthEventRow>>(`/auth/events${query}`),
  doctorsAdmin: () => request<DoctorRow[]>("/doctors"),
  createDoctor: (name: string) =>
    request<DoctorAdminRow>("/doctors", {
      method: "POST",
      body: JSON.stringify({ name }),
    }),
  syncHospitalSuites: () =>
    request<{ added: number; total: number }>("/doctors/sync-suites", {
      method: "POST",
    }),
  updateDoctor: (doctorId: number, payload: { name?: string; is_active?: boolean }) =>
    request<DoctorAdminRow>(`/doctors/${doctorId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  settings: () => request<Settings>("/settings"),
  updateSettings: (payload: Partial<Settings>) =>
    request<Settings>("/settings", { method: "PUT", body: JSON.stringify(payload) }),
  users: (query = "") => request<Page<UserRow>>(`/users${query}`),
  createUser: (payload: {
    username: string;
    email?: string | null;
    role: string;
    doctor_id?: number | null;
    password?: string;
  }) =>
    request<{ temp_password: string }>("/users", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateUser: (
    userId: string,
    payload: { role?: string; email?: string | null; doctor_id?: number | null; is_active?: boolean },
  ) =>
    request<UserRow>(`/users/${encodeURIComponent(userId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  resetUserPassword: (userId: string) =>
    request<{ temp_password: string }>(
      `/users/${encodeURIComponent(userId)}/reset-password`,
      { method: "POST", body: "{}" },
    ),
  forceLogoutUser: (userId: string) =>
    request<void>(`/users/${encodeURIComponent(userId)}/sessions`, {
      method: "DELETE",
    }),
};

export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}
