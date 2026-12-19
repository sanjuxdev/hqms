import { describe, expect, it } from "vitest";

import { SPECIALISTS, TITLE_GROUPS } from "./doctorTitles";

describe("specialist directory data", () => {
  it("covers every requested title group", () => {
    expect(TITLE_GROUPS).toHaveLength(7);
    expect(TITLE_GROUPS[2].titles).toContain("Cardiologist");
    expect(TITLE_GROUPS[6].titles).toContain("Palliative Care Specialist");
  });

  it("provides two or three described doctors per title", () => {
    for (const group of TITLE_GROUPS) {
      for (const title of group.titles) {
        const matches = SPECIALISTS.filter((item) => item.title === title);
        expect(matches.length).toBeGreaterThanOrEqual(2);
        expect(matches.length).toBeLessThanOrEqual(3);
        for (const doctor of matches) {
          expect(doctor.name).toMatch(/^Dr\. /);
          expect(["Female", "Male"]).toContain(doctor.gender);
          expect(doctor.description.length).toBeGreaterThan(40);
        }
      }
    }
  });

  it("includes all 124 supplied portrait images", () => {
    expect(SPECIALISTS.filter((doctor) => doctor.image).length).toBe(124);
    expect(SPECIALISTS.find((doctor) => doctor.name === "Dr. Elena Vance")?.image).toBe(
      "/images/doctors/general-physician-internist-1.jpg",
    );
  });
});
