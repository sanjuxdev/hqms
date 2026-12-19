/** Pure camera-distance helpers for the Live 3D OrbitControls zoom. */

export const CAMERA_MIN_DISTANCE = 3;
export const CAMERA_MAX_DISTANCE = 155;

export function clampDistance(
  distance: number,
  min = CAMERA_MIN_DISTANCE,
  max = CAMERA_MAX_DISTANCE,
): number {
  if (!Number.isFinite(distance)) return min;
  return Math.min(max, Math.max(min, distance));
}

/** Multiply the orbit radius by a dolly factor and clamp to the allowed range. */
export function dollyDistance(
  current: number,
  factor: number,
  min = CAMERA_MIN_DISTANCE,
  max = CAMERA_MAX_DISTANCE,
): number {
  if (!Number.isFinite(current) || !Number.isFinite(factor) || factor <= 0) {
    return clampDistance(current, min, max);
  }
  return clampDistance(current * factor, min, max);
}

/** Convert an orbit radius to a logarithmic 0 (farthest) .. 100 (closest) slider percent. */
export function distanceToZoomPercent(
  distance: number,
  min = CAMERA_MIN_DISTANCE,
  max = CAMERA_MAX_DISTANCE,
): number {
  if (!Number.isFinite(distance)) return 0;
  const safe = clampDistance(distance, min, max);
  if (min <= 0 || max <= min) return safe === min ? 100 : 0;
  const ratio = Math.log(max / safe) / Math.log(max / min);
  return Math.min(100, Math.max(0, ratio * 100));
}

/** Convert a slider percent (0 = farthest, 100 = closest) back to an orbit radius. */
export function zoomPercentToDistance(
  percent: number,
  min = CAMERA_MIN_DISTANCE,
  max = CAMERA_MAX_DISTANCE,
): number {
  if (min <= 0 || max <= min) return min;
  const clamped = Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0;
  return max * Math.pow(min / max, clamped / 100);
}
