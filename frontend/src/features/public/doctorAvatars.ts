/** Deterministic local SVG portrait generator for the synthetic doctor directory. */

const BACKGROUNDS = ["#ffd9cb", "#e1fdce", "#fbf4b8", "#e8e4da", "#dbe4ff"];
const COATS = ["#ffffff", "#eef2f7", "#d6f2e4", "#f7f1e6", "#e8e0f5"];
const SKINS = ["#8d5524", "#c68642", "#e0ac69", "#f1c27d", "#ffdbac"];
const HAIRS = ["#1b1b1b", "#3b2a20", "#6b4423", "#9b6b43", "#4a4a55"];

function hash(seed: string): number {
  let value = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    value ^= seed.charCodeAt(i);
    value = Math.imul(value, 16777619);
  }
  return Math.abs(value >>> 0);
}

function pick<T>(items: readonly T[], value: number): T {
  return items[value % items.length];
}

/** Build a unique, dependency-free portrait data URL for a synthetic doctor. */
export function doctorAvatar(seed: string): string {
  const value = hash(seed);
  const bg = pick(BACKGROUNDS, value);
  const coat = pick(COATS, Math.floor(value / 7));
  const skin = pick(SKINS, Math.floor(value / 13));
  const hair = pick(HAIRS, Math.floor(value / 19));
  const longHair = value % 2 === 0;
  const glasses = value % 3 === 0;
  const stethoscope = value % 4 !== 0;
  const hairPath = longHair
    ? "M32 14c-11 0-18 8-18 20v16h8V32c0-7 5-11 10-11s10 4 10 11v18h8V34c0-12-7-20-18-20Z"
    : "M32 14c-10 0-17 7-17 17 0 6 3 10 7 12V30c0-8 5-12 10-12s10 4 10 12v13c4-2 7-6 7-12 0-10-7-17-17-17Z";
  const glassesMarkup = glasses
    ? '<circle cx="25" cy="36" r="5" fill="none" stroke="#18181b" stroke-width="1.2"/><circle cx="39" cy="36" r="5" fill="none" stroke="#18181b" stroke-width="1.2"/><path d="M30 36h4" stroke="#18181b" stroke-width="1.2"/>'
    : '<circle cx="25" cy="36" r="1.6" fill="#18181b"/><circle cx="39" cy="36" r="1.6" fill="#18181b"/>';
  const stethoscopeMarkup = stethoscope
    ? '<path d="M24 56v10c0 5 4 8 8 8s8-3 8-8V60" fill="none" stroke="#3f4a63" stroke-width="2"/><circle cx="40" cy="58" r="3" fill="#3f4a63"/>'
    : '<path d="M28 55h8" stroke="#3f4a63" stroke-width="2"/>';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 80" role="img"><rect width="64" height="80" rx="12" fill="${bg}"/><path d="M8 80c1-16 10-24 24-24s23 8 24 24Z" fill="${coat}"/><path d="M32 58v22" stroke="#cbd5e1" stroke-width="1.5"/><path d="M27 56v8h10v-8" fill="${skin}"/><ellipse cx="32" cy="34" rx="15" ry="18" fill="${skin}"/><path d="${hairPath}" fill="${hair}"/>${glassesMarkup}<path d="M28 44c2.5 2 5.5 2 8 0" fill="none" stroke="#7c3f35" stroke-width="1.4" stroke-linecap="round"/>${stethoscopeMarkup}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
