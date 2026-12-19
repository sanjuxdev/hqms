import type { PatientGender } from "../../api/types";

/** Bundled CC0 generic patient avatars keyed by synthetic gender label. */
export const PATIENT_AVATAR_URLS: Record<PatientGender, string> = {
  FEMALE: "/models/patient-female.glb",
  MALE: "/models/patient-male.glb",
  OTHER: "/models/patient-other.glb",
};

/**
 * Resolve the decorative waiting-room avatar URL for a synthetic gender label.
 * Unknown or missing labels fall back to the generic "other" character.
 */
export function patientAvatarUrl(gender: PatientGender | string | null | undefined): string {
  if (gender === "FEMALE" || gender === "MALE" || gender === "OTHER") {
    return PATIENT_AVATAR_URLS[gender];
  }
  return PATIENT_AVATAR_URLS.OTHER;
}
