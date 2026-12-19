/**
 * Role and capability rules for the staff UI.
 *
 * The UI uses this to hide actions a user cannot perform. It is never the only
 * enforcement: FastAPI dependencies enforce the same matrix server-side.
 */

export type Role = "ADMIN" | "RECEPTIONIST" | "DOCTOR" | "VIEWER" | "PATIENT";

export type Capability =
  | "queue:read"
  | "queue:register"
  | "queue:cancel"
  | "queue:call"
  | "queue:transition"
  | "queue:override"
  | "doctors:read"
  | "doctors:manage"
  | "users:manage"
  | "analytics:read"
  | "audit:read"
  | "settings:manage"
  | "simulation:use";

const ALL: Capability[] = [
  "queue:read",
  "queue:register",
  "queue:cancel",
  "queue:call",
  "queue:transition",
  "queue:override",
  "doctors:read",
  "doctors:manage",
  "users:manage",
  "analytics:read",
  "audit:read",
  "settings:manage",
  "simulation:use",
];

export const ROLE_CAPABILITIES: Record<Role, ReadonlySet<Capability>> = {
  PATIENT: new Set<Capability>(),
  ADMIN: new Set(ALL),
  RECEPTIONIST: new Set<Capability>([
    "queue:read",
    "queue:register",
    "queue:cancel",
    "doctors:read",
  ]),
  DOCTOR: new Set<Capability>([
    "queue:read",
    "queue:call",
    "queue:transition",
    "doctors:read",
  ]),
  VIEWER: new Set<Capability>([
    "queue:read",
    "doctors:read",
  ]),
};

export const ROLE_LABEL: Record<Role, string> = {
  PATIENT: "Patient",
  ADMIN: "Administrator",
  RECEPTIONIST: "Receptionist",
  DOCTOR: "Doctor",
  VIEWER: "Viewer",
};

/** True when the role holds a capability. */
export function can(role: Role | null | undefined, capability: Capability): boolean {
  if (!role) return false;
  return ROLE_CAPABILITIES[role]?.has(capability) ?? false;
}

/** Landing route for a role after sign-in. */
export function homePathFor(role: Role): string {
  if (role === "PATIENT") return "/patient/dashboard";
  if (role === "DOCTOR") return "/console";
  if (role === "VIEWER") return "/live";
  return "/admin/dashboard";
}
