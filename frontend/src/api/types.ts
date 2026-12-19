/** Shared API shapes. Mirrors app/schemas.py; no patient identifiers exist. */

import type { Role } from "../lib/permissions";

export interface AuthUser {
  id: string;
  username: string;
  email: string | null;
  role: Role;
  doctor_id: number | null;
  is_active: boolean;
  permissions: string[];
  avatar_url?: string | null;
}

export interface SessionRow {
  id: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  current: boolean;
}

export interface DemoAccount {
  username: string;
  role: Role;
  label: string;
  description: string;
}

export interface DemoAccounts {
  enabled: boolean;
  password: string;
  accounts: DemoAccount[];
}

export type TriageLevel = 1 | 2 | 3;
export type PatientGender = "FEMALE" | "MALE" | "OTHER";
export type EntryStatus =
  | "WAITING"
  | "CALLED"
  | "IN_SERVICE"
  | "COMPLETED"
  | "NO_SHOW"
  | "CANCELLED";

export interface QueueEntryRow {
  id: number;
  ticket_code: string;
  triage_level: TriageLevel;
  status: EntryStatus;
  doctor_id: number | null;
  patient_gender: PatientGender;
  /** True when the entry was created by the automated simulation. */
  is_simulation?: boolean;
  /** Origin tag such as `sim:<session-id>`; null for real patients. */
  source?: string | null;
  arrived_at: string;
  called_at: string | null;
  started_at: string | null;
  completed_at: string | null;
}

export interface DoctorRow {
  id: number;
  name: string;
  is_active: boolean;
  current_entry: QueueEntryRow | null;
  display_name?: string | null;
  designation?: string | null;
  department?: string | null;
  avatar_url?: string | null;
  experience_years?: number | null;
  bio?: string | null;
}

export interface DoctorDirectoryRow {
  id: number;
  name: string;
  display_name: string;
  designation: string;
  department: string;
  avatar_url: string;
  experience_years: number;
  bio: string;
  is_active: boolean;
  is_busy: boolean;
}

export interface SnapshotEntry extends QueueEntryRow {
  /** Doctor display label, when supplied by the snapshot endpoint. */
  doctor?: string;
  /** Legacy ticket label; prefer `ticket_code`. */
  ticket?: string;
}

export interface Snapshot {
  now_serving: SnapshotEntry[];
  next: Array<SnapshotEntry | string>;
}

export function snapshotTicket(value: SnapshotEntry | string): string {
  return typeof value === "string" ? value : value.ticket_code || value.ticket || "—";
}

export function snapshotDoctor(value: SnapshotEntry): string {
  return value.doctor || `Room ${value.doctor_id ?? "—"}`;
}

export interface TriageMetrics {
  count: number;
  wait_mean_min: number | null;
  wait_median_min: number | null;
  wait_p90_min: number | null;
}

export interface MetricsSummary {
  total_entries: number;
  by_triage: Record<"EMERGENCY" | "URGENT" | "ROUTINE", TriageMetrics>;
  service_mean_min: number | null;
  throughput_per_hour: number;
  no_show_rate: number;
}

export interface HourlyPoint {
  hour: string;
  arrivals: number;
  completions: number;
}

export interface EventRow {
  id: number;
  entry_id: number;
  event_type: string;
  from_status: string | null;
  to_status: string;
  doctor_id: number | null;
  detail?: string | null;
  occurred_at: string;
}

export interface Page<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface QueueEntryDetail extends QueueEntryRow {
  events: EventRow[];
}

export interface AuthEventRow {
  id: number;
  event_type: string;
  actor_user_id: string | null;
  target_user_id: string | null;
  detail: string | null;
  occurred_at: string;
}

export interface UserRow {
  id: string;
  username: string;
  email: string | null;
  role: Role;
  doctor_id: number | null;
  is_active: boolean;
  created_at: string;
  last_login_at: string | null;
  active_sessions: number;
  avatar_url?: string | null;
}

export interface DoctorAdminRow {
  id: number;
  name: string;
  is_active: boolean;
}

export interface Settings {
  clinic_name: string;
  display_message: string;
  display_chime: boolean;
  grace_minutes: number;
  aging_minutes: number;
}

export interface ApiErrorBody {
  error?: { code?: string; message?: string; details?: unknown };
  detail?: string;
}

export interface AutoSimAssessment {
  patient_id: string;
  condition: string;
  priority: string;
  triage_level: number;
  assessment_status: string;
  room_requirements: string[];
  reason: string;
}

export interface AutoSimScenarioOption {
  id: string;
  title: string;
  description: string;
  total_patients: number;
}

export interface AutoSimLifecycleUpdate {
  ticket_code: string;
  status: EntryStatus;
  room_name?: string | null;
  room_title?: string | null;
  room_code?: string | null;
}

export interface AutoSimStepResult {
  scenario?: string;
  scenario_title?: string;
  step_index: number;
  total_steps: number;
  patient_id: string;
  age: number;
  symptom: string;
  entry: QueueEntryRow;
  assessment: AutoSimAssessment;
  assigned_room: string | null;
  assigned_room_id?: number | null;
  assigned_room_title?: string | null;
  assigned_room_code?: string | null;
  predecessor_ticket: string | null;
  predecessor_room: string | null;
  predecessor_room_title?: string | null;
  predecessor_room_code?: string | null;
  inherited_room: boolean;
  routing_reason?: string | null;
  lifecycle_updates?: AutoSimLifecycleUpdate[];
  waiting_count: number;
  waiting_capacity: number;
  occupied_rooms?: number;
  total_active_rooms?: number;
}

export interface AutoSimScenario {
  scenario?: string;
  title?: string;
  description?: string;
  total_patients: number;
  patients: Array<{
    patient_id: string;
    condition: string;
    priority: string;
    triage_level: number;
    gender: PatientGender;
    age: number;
    symptom: string;
    room_preference: string | null;
  }>;
  scenarios?: AutoSimScenarioOption[];
}
