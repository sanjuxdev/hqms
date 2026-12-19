import { describe, expect, it } from "vitest";

import { can, homePathFor, ROLE_CAPABILITIES } from "./permissions";

describe("permission matrix", () => {
  it("gives admins every capability", () => {
    for (const capability of ROLE_CAPABILITIES.ADMIN) {
      expect(can("ADMIN", capability)).toBe(true);
    }
    expect(can("ADMIN", "users:manage")).toBe(true);
    expect(can("ADMIN", "settings:manage")).toBe(true);
  });

  it("keeps reception away from clinical and administrative mutations", () => {
    expect(can("RECEPTIONIST", "queue:register")).toBe(true);
    expect(can("RECEPTIONIST", "queue:cancel")).toBe(true);
    expect(can("RECEPTIONIST", "queue:call")).toBe(false);
    expect(can("RECEPTIONIST", "users:manage")).toBe(false);
    expect(can("RECEPTIONIST", "analytics:read")).toBe(false);
  });

  it("lets doctors call and transition but not manage staff", () => {
    expect(can("DOCTOR", "queue:call")).toBe(true);
    expect(can("DOCTOR", "queue:transition")).toBe(true);
    expect(can("DOCTOR", "queue:register")).toBe(false);
    expect(can("DOCTOR", "doctors:manage")).toBe(false);
  });

  it("makes viewers strictly read-only without insights or queue mutations", () => {
    expect(can("VIEWER", "queue:read")).toBe(true);
    expect(can("VIEWER", "doctors:read")).toBe(true);
    expect(can("VIEWER", "analytics:read")).toBe(false);
    expect(can("VIEWER", "audit:read")).toBe(false);
    expect(can("VIEWER", "queue:register")).toBe(false);
    expect(can("VIEWER", "queue:call")).toBe(false);
    expect(can("VIEWER", "settings:manage")).toBe(false);
  });

  it("denies everything for a missing role", () => {
    expect(can(null, "queue:read")).toBe(false);
    expect(can(undefined, "queue:read")).toBe(false);
  });

  it("routes doctors to their console, viewers to live 3D, patients to portal, and staff to dashboard", () => {
    expect(homePathFor("DOCTOR")).toBe("/console");
    expect(homePathFor("VIEWER")).toBe("/live");
    expect(homePathFor("ADMIN")).toBe("/admin/dashboard");
    expect(homePathFor("RECEPTIONIST")).toBe("/admin/dashboard");
    expect(homePathFor("PATIENT")).toBe("/patient/dashboard");
  });
});
