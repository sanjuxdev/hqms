import { describe, expect, it } from "vitest";

import {
  formatClock,
  formatMinutes,
  formatPercent,
  initials,
  minutesSince,
  sortByPriority,
} from "./format";

describe("format helpers", () => {
  it("renders sub-minute, minute, and hour waits", () => {
    expect(formatMinutes(0.4)).toBe("<1m");
    expect(formatMinutes(14.4)).toBe("14m");
    expect(formatMinutes(60)).toBe("1h");
    expect(formatMinutes(95)).toBe("1h 35m");
    expect(formatMinutes(null)).toBe("—");
  });

  it("renders percentages with a fixed precision", () => {
    expect(formatPercent(0.0625)).toBe("6.3%");
    expect(formatPercent(0)).toBe("0.0%");
    expect(formatPercent(null)).toBe("—");
  });

  it("converts a UTC timestamp into minutes since arrival", () => {
    const arrived = "2026-01-12T09:00:00Z";
    const now = new Date("2026-01-12T09:30:00Z").getTime();
    expect(minutesSince(arrived, now)).toBe(30);
    expect(minutesSince(null, now)).toBeNull();
    expect(minutesSince("not-a-date", now)).toBeNull();
  });

  it("formats clock times and tolerates bad input", () => {
    expect(formatClock("2026-01-12T09:05:00Z")).toMatch(/\d{2}:\d{2}/);
    expect(formatClock(null)).toBe("—");
    expect(formatClock("nope")).toBe("—");
  });

  it("builds initials from display names", () => {
    expect(initials("Doctor 1")).toBe("D1");
    expect(initials("Maria de Souza")).toBe("MD");
    expect(initials("   ")).toBe("");
  });

  it("orders waiting entries by Emergency > Urgent > Routine regardless of check-in time", () => {
    const routineEarly = { id: 1, triage_level: 3, arrived_at: "2026-01-12T09:13:00Z" };
    const urgentMid = { id: 2, triage_level: 2, arrived_at: "2026-01-12T10:00:00Z" };
    const emergencyLate = { id: 3, triage_level: 1, arrived_at: "2026-01-12T11:37:00Z" };
    expect(
      sortByPriority([routineEarly, urgentMid, emergencyLate]).map((item) => item.id),
    ).toEqual([3, 2, 1]);
  });
});
