import { describe, expect, it } from "vitest";

import { PATIENT_AVATAR_URLS, patientAvatarUrl } from "./avatarAssets";

describe("patientAvatarUrl", () => {
  it("maps each synthetic gender to a bundled generic avatar", () => {
    expect(patientAvatarUrl("FEMALE")).toBe(PATIENT_AVATAR_URLS.FEMALE);
    expect(patientAvatarUrl("MALE")).toBe(PATIENT_AVATAR_URLS.MALE);
    expect(patientAvatarUrl("OTHER")).toBe(PATIENT_AVATAR_URLS.OTHER);
  });

  it("uses the generic fallback for missing or unexpected labels", () => {
    expect(patientAvatarUrl(null)).toBe(PATIENT_AVATAR_URLS.OTHER);
    expect(patientAvatarUrl(undefined)).toBe(PATIENT_AVATAR_URLS.OTHER);
    expect(patientAvatarUrl("UNKNOWN")).toBe(PATIENT_AVATAR_URLS.OTHER);
  });
});
