import { describe, expect, it } from "vitest";

import { doctorAvatar } from "./doctorAvatars";

describe("doctorAvatar", () => {
  it("returns a self-contained SVG data URL", () => {
    const url = doctorAvatar("Cardiology-1");
    expect(url).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
    expect(decodeURIComponent(url)).toContain("<svg");
    expect(decodeURIComponent(url)).not.toContain("<script");
  });

  it("is deterministic for the same seed and different for different seeds", () => {
    expect(doctorAvatar("Dr. Elena Vance")).toBe(doctorAvatar("Dr. Elena Vance"));
    expect(doctorAvatar("Dr. Elena Vance")).not.toBe(doctorAvatar("Dr. Marcus Thorne"));
  });
});
