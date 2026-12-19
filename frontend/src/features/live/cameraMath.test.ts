import { describe, expect, it } from "vitest";

import {
  CAMERA_MAX_DISTANCE,
  CAMERA_MIN_DISTANCE,
  clampDistance,
  distanceToZoomPercent,
  dollyDistance,
  zoomPercentToDistance,
} from "./cameraMath";

describe("Live 3D camera zoom math", () => {
  it("clamps orbit distances to the allowed range", () => {
    expect(clampDistance(1)).toBe(CAMERA_MIN_DISTANCE);
    expect(clampDistance(-5)).toBe(CAMERA_MIN_DISTANCE);
    expect(clampDistance(1000)).toBe(CAMERA_MAX_DISTANCE);
    expect(clampDistance(Number.NaN)).toBe(CAMERA_MIN_DISTANCE);
  });

  it("dollies in and out with clamping", () => {
    const closer = dollyDistance(20, 0.8);
    const farther = dollyDistance(20, 1.25);
    expect(closer).toBeCloseTo(16);
    expect(farther).toBeCloseTo(25);
    expect(dollyDistance(CAMERA_MIN_DISTANCE, 0.5)).toBe(CAMERA_MIN_DISTANCE);
    expect(dollyDistance(CAMERA_MAX_DISTANCE, 2)).toBe(CAMERA_MAX_DISTANCE);
    expect(dollyDistance(20, 0)).toBe(20);
  });

  it("maps the closest and farthest distances to 100 and 0 percent", () => {
    expect(distanceToZoomPercent(CAMERA_MAX_DISTANCE)).toBeCloseTo(0);
    expect(distanceToZoomPercent(CAMERA_MIN_DISTANCE)).toBeCloseTo(100);
    expect(distanceToZoomPercent(1000)).toBeCloseTo(0);
    expect(distanceToZoomPercent(1)).toBeCloseTo(100);
  });

  it("round-trips percent and distance on a log scale", () => {
    for (const percent of [0, 25, 50, 75, 100]) {
      const distance = zoomPercentToDistance(percent);
      expect(distanceToZoomPercent(distance)).toBeCloseTo(percent);
    }
    expect(zoomPercentToDistance(50)).toBeCloseTo(
      Math.sqrt(CAMERA_MIN_DISTANCE * CAMERA_MAX_DISTANCE),
    );
  });

  it("clamps slider percentages before converting", () => {
    expect(zoomPercentToDistance(-20)).toBe(CAMERA_MAX_DISTANCE);
    expect(zoomPercentToDistance(140)).toBe(CAMERA_MIN_DISTANCE);
    expect(zoomPercentToDistance(Number.NaN)).toBe(CAMERA_MAX_DISTANCE);
  });
});
