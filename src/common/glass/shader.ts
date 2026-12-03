import type { GlassContour } from './contour';

// The squircle bezel and Snell's-law profile are adapted from Glissé (MIT).
// https://github.com/0kzh/glisse/blob/9db9c322e8f86c684d6e07612e1bccebd94e1de0/src/internal/lens.ts
const PROFILE_STEPS = 128;
const glassBend = (() => {
  const profile = Array.from({ length: PROFILE_STEPS + 1 }, (_, step) => {
    const edgeward = 1 - Math.max(1 / 256, step / PROFILE_STEPS);
    const surfaceHeight = Math.sqrt(Math.sqrt(1 - edgeward ** 4));
    const incident = Math.atan2(edgeward ** 3, surfaceHeight ** 3);
    const transmitted = Math.asin(Math.sin(incident) / 1.5);
    return Math.tan(incident - transmitted) * (.6 + surfaceHeight);
  });
  const peak = Math.max(...profile);
  return profile.map(bend => bend / peak);
})();
const flat = { x: 0, y: 0 };

/** Trace rays inward through the bevel. The center has no optical power. */
export function liquidGlassSample(point: GlassContour, bevel: number) {
  if (point.depth < 0 || point.depth >= bevel) return flat;
  const index = point.depth * PROFILE_STEPS / bevel;
  const lower = Math.min(PROFILE_STEPS - 1, Math.floor(index));
  const bend = glassBend[lower] + (glassBend[lower + 1] - glassBend[lower]) * (index - lower);
  // Scale the control's lens to the search window and keep long edges legible.
  const pull = Math.min(52, bevel * 1.8) * bend;
  return { x: -point.nx * pull, y: -point.ny * pull };
}

export const RIM_LIGHT_DEPTH = 7;

/** A narrow reflection and soft glow along the edges facing up or down. */
export function glassRimLight(point: GlassContour, pixelSize: number) {
  const inside = Math.max(0, point.depth);
  if (inside >= RIM_LIGHT_DEPTH) return 0;
  const coverage = Math.max(0, Math.min(1, .5 + point.depth / pixelSize));
  const highlight = Math.max(0, 1 - inside / 1.3) ** .8;
  const glow = .27 * Math.exp(-inside / 2.3) * (1 - inside / RIM_LIGHT_DEPTH);
  return coverage * Math.abs(point.ny) ** 3 * Math.max(highlight, glow);
}

/** Encode CSS-pixel offsets into the signed range sampled by feDisplacementMap. */
export function normalizeLiquidGlassField(xs: Float32Array, ys: Float32Array) {
  let peak = 0;
  for (let i = 0; i < xs.length; i++) peak = Math.max(peak, Math.abs(xs[i]), Math.abs(ys[i]));
  const scale = Math.max(.01, peak * 2);
  for (let i = 0; i < xs.length; i++) {
    xs[i] = Math.max(0, Math.min(255, 255 * (xs[i] / scale + .5)));
    ys[i] = Math.max(0, Math.min(255, 255 * (ys[i] / scale + .5)));
  }
  return scale;
}
