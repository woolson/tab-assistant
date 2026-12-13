import React, { useEffect, useRef, useState } from 'react';

type CanvasSeasonalTheme = 'christmas' | 'newYear' | 'springFestival' | 'winter';

const isCanvasTheme = (value: string | undefined): value is CanvasSeasonalTheme => (
  value === 'christmas'
  || value === 'newYear'
  || value === 'springFestival'
  || value === 'winter'
);

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const easeOutCubic = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);

// ============================================================================
// Nano Banana Calibrated Macaron Pastel Palette (Light & Dark UI surfaces)
// ============================================================================
type MacaronColorKey = 'pink' | 'lavender' | 'mint' | 'sky' | 'lemon' | 'peach';
type RGB = readonly [number, number, number];

const MACARON_LIGHT: Record<MacaronColorKey, RGB> = {
  pink: [255, 130, 164],     // #FF82A4 Strawberry Macaron
  lavender: [181, 148, 255], // #B594FF Taro Lavender Macaron
  mint: [88, 218, 200],      // #58DAC8 Pistachio Ice Mint
  sky: [120, 190, 255],      // #78BEFF Sea-Salt Sky Blue
  lemon: [255, 214, 108],    // #FFD66C Lemon Cream
  peach: [255, 160, 132],    // #FFA084 Peach Apricot
};

const MACARON_DARK: Record<MacaronColorKey, RGB> = {
  pink: [255, 152, 182],
  lavender: [198, 172, 255],
  mint: [108, 236, 218],
  sky: [142, 204, 255],
  lemon: [255, 226, 132],
  peach: [255, 178, 152],
};

const rgba = ([r, g, b]: RGB, a: number) => `rgba(${r}, ${g}, ${b}, ${clamp01(a).toFixed(3)})`;

/**
 * Concave 4-point editorial diamond star (`✦`) from Nano Banana's concept sheets.
 */
function drawConcaveFourStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  rot: number,
  fillStyle: string,
  waist = 0.24,
) {
  if (r <= 0.1) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.fillStyle = fillStyle;
  const c = r * waist;
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.quadraticCurveTo(c, -c, r, 0);
  ctx.quadraticCurveTo(c, c, 0, r);
  ctx.quadraticCurveTo(-c, c, -r, 0);
  ctx.quadraticCurveTo(-c, -c, 0, -r);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
) {
  const r = Math.min(radius, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Rounded-vertex polygon helper (for lineless geometric tree tiers with smooth corners).
 */
function traceRoundedPolygon(
  ctx: CanvasRenderingContext2D,
  pts: ReadonlyArray<readonly [number, number]>,
  cornerRadius: number,
) {
  const n = pts.length;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];

    const v1x = prev[0] - curr[0];
    const v1y = prev[1] - curr[1];
    const v2x = next[0] - curr[0];
    const v2y = next[1] - curr[1];
    const len1 = Math.hypot(v1x, v1y) || 1;
    const len2 = Math.hypot(v2x, v2y) || 1;
    const r = Math.min(cornerRadius, len1 * 0.35, len2 * 0.35);

    const p1x = curr[0] + (v1x / len1) * r;
    const p1y = curr[1] + (v1y / len1) * r;
    const p2x = curr[0] + (v2x / len2) * r;
    const p2y = curr[1] + (v2y / len2) * r;

    if (i === 0) ctx.moveTo(p1x, p1y);
    else ctx.lineTo(p1x, p1y);
    ctx.quadraticCurveTo(curr[0], curr[1], p2x, p2y);
  }
  ctx.closePath();
}

// ============================================================================
// 1. NEW YEAR ('newYear'): Pastel Macaron Weeping-Willow Fireworks
// ============================================================================
interface FireworkParticleSpec {
  angle: number;
  speed: number;
  drag: number;
  gravity: number;
  life: number;
  tone: MacaronColorKey;
  width: number;
  twinklePhase: number;
}

interface FireworkShellSpec {
  launchTime: number;
  flightDuration: number;
  startX: number;
  startY: number;
  peakX: number;
  peakY: number;
  scale: number;
  trailTone: MacaronColorKey;
  particles: FireworkParticleSpec[];
}

function createShellParticles(
  countOuter: number,
  countInner: number,
  outerTones: MacaronColorKey[],
  innerTones: MacaronColorKey[],
  seedOffset: number,
): FireworkParticleSpec[] {
  const list: FireworkParticleSpec[] = [];
  const pseudo = (i: number) => {
    const x = Math.sin((i + seedOffset) * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };

  for (let i = 0; i < countOuter; i++) {
    const r1 = pseudo(i * 3 + 1);
    const r2 = pseudo(i * 3 + 2);
    const r3 = pseudo(i * 3 + 3);
    const baseAngle = (i / countOuter) * Math.PI * 2;
    const angle = baseAngle + (r1 - 0.5) * 0.16;
    const speed = 50 + r2 * 18;
    const tone = outerTones[i % outerTones.length];
    list.push({
      angle,
      speed,
      drag: 2.75 + r1 * 0.45,
      gravity: 13.5 + r2 * 4,
      life: 2.05 + r3 * 0.55,
      tone,
      width: 1.15 + r2 * 0.25,
      twinklePhase: r1 * Math.PI * 2,
    });
  }

  for (let i = 0; i < countInner; i++) {
    const r1 = pseudo(100 + i * 3 + 1);
    const r2 = pseudo(100 + i * 3 + 2);
    const baseAngle = ((i + 0.5) / countInner) * Math.PI * 2;
    const angle = baseAngle + (r1 - 0.5) * 0.22;
    list.push({
      angle,
      speed: 23 + r2 * 12,
      drag: 3.1,
      gravity: 10.5,
      life: 1.55 + r1 * 0.4,
      tone: innerTones[i % innerTones.length],
      width: 0.95,
      twinklePhase: r2 * Math.PI * 2,
    });
  }

  return list;
}

const NEW_YEAR_SHELLS: FireworkShellSpec[] = [
  {
    launchTime: 0.0,
    flightDuration: 0.68,
    startX: 46,
    startY: 136,
    peakX: 43,
    peakY: 54,
    scale: 1,
    trailTone: 'pink',
    particles: createShellParticles(
      22,
      10,
      ['pink', 'lavender', 'lemon', 'pink', 'mint'],
      ['lemon', 'lavender', 'mint'],
      7,
    ),
  },
  {
    launchTime: 0.72,
    flightDuration: 0.64,
    startX: 84,
    startY: 136,
    peakX: 87,
    peakY: 38,
    scale: 0.78,
    trailTone: 'lavender',
    particles: createShellParticles(
      18,
      8,
      ['mint', 'sky', 'lavender', 'pink'],
      ['pink', 'lemon', 'sky'],
      41,
    ),
  },
];

function particlePos(
  shell: FireworkShellSpec,
  p: FireworkParticleSpec,
  tau: number,
): [number, number] {
  const s = (1 - Math.exp(-p.drag * tau)) / p.drag;
  const vx = Math.cos(p.angle) * p.speed * shell.scale;
  const vy = Math.sin(p.angle) * p.speed * shell.scale;
  const x = shell.peakX + vx * s;
  const y = shell.peakY + vy * s + p.gravity * shell.scale * (tau - s);
  return [x, y];
}

function renderNewYearFireworks(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  isDark: boolean,
) {
  ctx.clearRect(0, 0, w, h);
  ctx.save();

  const palette = isDark ? MACARON_DARK : MACARON_LIGHT;

  for (const shell of NEW_YEAR_SHELLS) {
    if (t >= shell.launchTime && t <= shell.launchTime + shell.flightDuration + 0.08) {
      const p = clamp01((t - shell.launchTime) / shell.flightDuration);
      const headProgress = 1 - Math.pow(1 - p, 2.35);
      const tailProgress = 1 - Math.pow(1 - clamp01(p - 0.24), 2.35);
      const fadeOut = 1 - smoothstep(shell.flightDuration - 0.06, shell.flightDuration + 0.08, t - shell.launchTime);

      const hx = shell.startX + (shell.peakX - shell.startX) * headProgress + Math.sin(p * 7) * 1.1;
      const hy = shell.startY + (shell.peakY - shell.startY) * headProgress;
      const tx = shell.startX + (shell.peakX - shell.startX) * tailProgress;
      const ty = shell.startY + (shell.peakY - shell.startY) * tailProgress;

      const trailRgb = palette[shell.trailTone];
      const grad = ctx.createLinearGradient(tx, ty, hx, hy);
      grad.addColorStop(0, rgba(trailRgb, 0));
      grad.addColorStop(1, rgba(trailRgb, 0.85 * fadeOut));

      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(hx, hy);
      ctx.strokeStyle = grad;
      ctx.lineWidth = 1.35 * shell.scale;
      ctx.lineCap = 'round';
      ctx.stroke();

      const tipGlow = ctx.createRadialGradient(hx, hy, 0, hx, hy, 5 * shell.scale);
      tipGlow.addColorStop(0, rgba(trailRgb, 0.68 * fadeOut));
      tipGlow.addColorStop(1, rgba(trailRgb, 0));
      ctx.fillStyle = tipGlow;
      ctx.beginPath();
      ctx.arc(hx, hy, 5 * shell.scale, 0, Math.PI * 2);
      ctx.fill();
    }

    const burstStart = shell.launchTime + shell.flightDuration;
    if (t >= burstStart) {
      const tau = t - burstStart;

      if (tau < 0.42) {
        const flashAlpha = (1 - tau / 0.42) * (isDark ? 0.34 : 0.24);
        const radius = (6 + easeOutCubic(tau / 0.42) * 18) * shell.scale;
        const coreRgb = palette[shell.trailTone];
        const coreGrad = ctx.createRadialGradient(
          shell.peakX, shell.peakY, 0,
          shell.peakX, shell.peakY, radius,
        );
        coreGrad.addColorStop(0, `rgba(255, 246, 252, ${flashAlpha.toFixed(3)})`);
        coreGrad.addColorStop(0.45, rgba(coreRgb, flashAlpha * 0.6));
        coreGrad.addColorStop(1, rgba(coreRgb, 0));
        ctx.fillStyle = coreGrad;
        ctx.beginPath();
        ctx.arc(shell.peakX, shell.peakY, radius, 0, Math.PI * 2);
        ctx.fill();
      }

      for (const p of shell.particles) {
        if (tau > p.life) continue;
        const lifeRatio = tau / p.life;
        const fade = (1 - smoothstep(0.42, 1.0, lifeRatio)) * smoothstep(0, 0.05, tau);
        if (fade <= 0.005) continue;

        const twinkle = lifeRatio > 0.45
          ? 0.68 + 0.32 * Math.sin(tau * 20 + p.twinklePhase)
          : 1;
        const alpha = fade * twinkle * (isDark ? 0.94 : 0.9);

        const tailSpan = Math.min(tau, 0.34 * (1 - lifeRatio * 0.35));
        const steps = 5;
        const pts: Array<[number, number]> = [];
        for (let s = 0; s <= steps; s++) {
          const sampleTau = tau - tailSpan * (1 - s / steps);
          pts.push(particlePos(shell, p, sampleTau));
        }

        const [x0, y0] = pts[0];
        const [xh, yh] = pts[pts.length - 1];
        const toneRgb = palette[p.tone];

        const grad = ctx.createLinearGradient(x0, y0, xh, yh);
        grad.addColorStop(0, rgba(toneRgb, 0));
        grad.addColorStop(0.55, rgba(toneRgb, alpha * 0.5));
        grad.addColorStop(1, rgba(toneRgb, alpha));

        ctx.beginPath();
        ctx.moveTo(x0, y0);
        for (let s = 1; s < pts.length; s++) {
          ctx.lineTo(pts[s][0], pts[s][1]);
        }
        ctx.strokeStyle = grad;
        ctx.lineWidth = p.width * shell.scale * (1 - lifeRatio * 0.32);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();

        ctx.fillStyle = rgba(toneRgb, Math.min(1, alpha * 1.1));
        ctx.beginPath();
        ctx.arc(xh, yh, 0.95 * shell.scale, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  ctx.restore();
}

// ============================================================================
// 2. CHRISTMAS ('christmas'): Nano Banana Editorial Macaron Mint Tree + Fairy Lights
//    (4 rounded geometric mint tiers + mint trapezoid trunk + sweeping white
//     garland cords + pendant teardrop pastel bulbs + floating starlight motes)
// ============================================================================
interface GarlandStrandSpec {
  p0: readonly [number, number]; // relative to (cx, 0)
  cp: readonly [number, number];
  p1: readonly [number, number];
  bulbs: ReadonlyArray<{
    u: number; // parameter [0..1] along quadratic curve
    tone: MacaronColorKey;
    tilt: number;
    freq: number;
    phase: number;
  }>;
}

const TREE_GARLANDS: GarlandStrandSpec[] = [
  // Strand 1: Top tier diagonal sweep (top-right -> lower-left)
  {
    p0: [7.5, 49],
    cp: [-1, 56],
    p1: [-11.5, 57.5],
    bulbs: [
      { u: 0.24, tone: 'sky', tilt: 0.16, freq: 3.9, phase: 0.4 },
      { u: 0.58, tone: 'lavender', tilt: 0.1, freq: 4.4, phase: 2.3 },
      { u: 0.86, tone: 'pink', tilt: -0.08, freq: 3.7, phase: 4.1 },
    ],
  },
  // Strand 2: Second tier sweep (upper-left -> lower-right)
  {
    p0: [-13, 66],
    cp: [1, 74],
    p1: [18.5, 76],
    bulbs: [
      { u: 0.16, tone: 'lavender', tilt: -0.14, freq: 4.2, phase: 1.5 },
      { u: 0.44, tone: 'lemon', tilt: -0.04, freq: 3.6, phase: 3.6 },
      { u: 0.71, tone: 'pink', tilt: 0.06, freq: 4.5, phase: 0.9 },
      { u: 0.92, tone: 'sky', tilt: 0.15, freq: 3.8, phase: 5.1 },
    ],
  },
  // Strand 3: Third tier diagonal drape (mid-right -> bottom-left)
  {
    p0: [20, 81],
    cp: [-1, 93],
    p1: [-24, 92],
    bulbs: [
      { u: 0.22, tone: 'lavender', tilt: 0.14, freq: 4.1, phase: 2.8 },
      { u: 0.5, tone: 'lemon', tilt: 0.05, freq: 3.5, phase: 0.2 },
      { u: 0.76, tone: 'lavender', tilt: -0.06, freq: 4.6, phase: 4.4 },
      { u: 0.92, tone: 'pink', tilt: -0.12, freq: 3.9, phase: 1.9 },
    ],
  },
  // Strand 4: Bottom tier sweeping lower garland (left -> bottom-right)
  {
    p0: [-28, 105],
    cp: [2, 114],
    p1: [31, 105.5],
    bulbs: [
      { u: 0.14, tone: 'pink', tilt: -0.1, freq: 3.8, phase: 3.2 },
      { u: 0.34, tone: 'lavender', tilt: -0.05, freq: 4.3, phase: 1.1 },
      { u: 0.54, tone: 'lemon', tilt: 0.02, freq: 4.0, phase: 4.9 },
      { u: 0.74, tone: 'pink', tilt: 0.08, freq: 3.6, phase: 2.1 },
      { u: 0.9, tone: 'sky', tilt: 0.12, freq: 4.4, phase: 0.6 },
    ],
  },
];

const AMBIENT_TREE_MOTES: ReadonlyArray<{
  dx: number;
  y: number;
  r: number;
  tone: MacaronColorKey | 'white';
  kind: 'star' | 'dot';
  phase: number;
  freq: number;
}> = [
  // Crisp white inner foliage sparkles (like 03 · Peak Shimmer)
  { dx: 1.5, y: 47, r: 2.3, tone: 'white', kind: 'star', phase: 0.5, freq: 3.4 },
  { dx: 6.5, y: 67, r: 2.6, tone: 'white', kind: 'star', phase: 2.1, freq: 3.8 },
  { dx: -9.5, y: 83, r: 2.2, tone: 'white', kind: 'star', phase: 3.9, freq: 3.2 },
  { dx: -14.5, y: 103, r: 2.9, tone: 'white', kind: 'star', phase: 1.3, freq: 3.6 },
  { dx: 18, y: 109, r: 2.1, tone: 'white', kind: 'star', phase: 4.7, freq: 4.0 },
  // Outer floating pastel shimmer motes around silhouette
  { dx: -26, y: 66, r: 3.2, tone: 'lemon', kind: 'star', phase: 1.0, freq: 3.1 },
  { dx: 22, y: 51, r: 2.8, tone: 'pink', kind: 'star', phase: 2.7, freq: 3.5 },
  { dx: -34, y: 99, r: 2.7, tone: 'lavender', kind: 'star', phase: 4.2, freq: 3.3 },
  { dx: 35, y: 98, r: 2.3, tone: 'lemon', kind: 'star', phase: 0.8, freq: 3.7 },
  { dx: -20, y: 50, r: 1.3, tone: 'lavender', kind: 'dot', phase: 1.8, freq: 2.9 },
  { dx: 29, y: 68, r: 1.5, tone: 'lavender', kind: 'dot', phase: 3.4, freq: 2.7 },
  { dx: 34, y: 80, r: 1.3, tone: 'pink', kind: 'dot', phase: 0.3, freq: 3.2 },
  { dx: -31, y: 80, r: 1.35, tone: 'lemon', kind: 'dot', phase: 2.4, freq: 3.0 },
];

function evalQuad(
  p0: readonly [number, number],
  cp: readonly [number, number],
  p1: readonly [number, number],
  u: number,
): [number, number] {
  const m = 1 - u;
  return [
    m * m * p0[0] + 2 * m * u * cp[0] + u * u * p1[0],
    m * m * p0[1] + 2 * m * u * cp[1] + u * u * p1[1],
  ];
}

function drawPendantFairyBulb(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  tilt: number,
  rgb: RGB,
  brightness: number,
  isDark: boolean,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);

  // Soft bokeh halo centered on the pendant bulb belly
  const glowR = 4.2 + brightness * 4.6;
  const halo = ctx.createRadialGradient(0, 3.1, 0, 0, 3.1, glowR);
  halo.addColorStop(0, rgba(rgb, brightness * (isDark ? 0.62 : 0.46)));
  halo.addColorStop(1, rgba(rgb, 0));
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 3.1, glowR, 0, Math.PI * 2);
  ctx.fill();

  // Tiny mint-slate socket cap attached to the white cord
  ctx.fillStyle = isDark ? 'rgba(176, 224, 216, 0.85)' : 'rgba(104, 178, 168, 0.88)';
  traceRoundedRect(ctx, -1.05, -0.4, 2.1, 1.5, 0.55);
  ctx.fill();

  // Teardrop pastel glass bulb hanging below socket
  const s = 0.94 + brightness * 0.12;
  ctx.save();
  ctx.translate(0, 1.0);
  ctx.scale(s, s);
  ctx.beginPath();
  ctx.moveTo(-0.9, 0);
  ctx.bezierCurveTo(-2.1, 1.3, -2.0, 4.3, 0, 4.5);
  ctx.bezierCurveTo(2.0, 4.3, 2.1, 1.3, 0.9, 0);
  ctx.closePath();
  ctx.fillStyle = rgba(rgb, 0.74 + 0.26 * brightness);
  ctx.fill();

  // Creamy warm inner filament glow & specular highlight dot
  ctx.fillStyle = `rgba(255, 253, 246, ${(0.35 + 0.58 * brightness).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(-0.35, 2.35, 0.72, 1.05, -0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.restore();
}

function renderChristmasTree(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  isDark: boolean,
) {
  ctx.clearRect(0, 0, w, h);

  // 01 · Silhouette Fade-In -> 02 · Alternating Twinkle -> 03 · Peak Shimmer -> Gentle Fade-Out
  const stageAlpha = smoothstep(0, 0.75, t) * (1 - smoothstep(6.5, 7.5, t));
  if (stageAlpha <= 0.005) return;

  const lightsReveal = smoothstep(0.45, 1.25, t);
  const peakBoost = smoothstep(2.0, 3.2, t) * (1 - smoothstep(5.4, 6.6, t));

  ctx.save();
  ctx.globalAlpha = stageAlpha;

  const palette = isDark ? MACARON_DARK : MACARON_LIGHT;
  const cx = 64;

  // 1. Tapered mint-teal trapezoid trunk (matching Nano Banana editorial design — no muddy brown!)
  traceRoundedPolygon(
    ctx,
    [
      [cx - 4.6, 112],
      [cx + 4.6, 112],
      [cx + 6.4, 125.5],
      [cx - 6.4, 125.5],
    ],
    2.2,
  );
  ctx.fillStyle = isDark ? '#54ccb9' : '#65d7c6';
  ctx.fill();

  // Subtle diagonal trunk shadow under lowest tier
  ctx.beginPath();
  ctx.moveTo(cx - 4.4, 113.5);
  ctx.lineTo(cx + 4.8, 113.5);
  ctx.lineTo(cx + 5.3, 118.2);
  ctx.lineTo(cx - 4.8, 115.6);
  ctx.closePath();
  ctx.fillStyle = isDark ? 'rgba(32, 134, 122, 0.34)' : 'rgba(54, 168, 152, 0.25)';
  ctx.fill();

  // 2. Four overlapping rounded geometric pistachio-mint tiers (bottom -> top)
  const tiers: ReadonlyArray<{
    apexY: number;
    baseY: number;
    halfW: number;
    radius: number;
    topColor: string;
    botColor: string;
  }> = [
    {
      apexY: 74,
      baseY: 114.5,
      halfW: 34.5,
      radius: 4.8,
      topColor: isDark ? '#6ce6d4' : '#7ae9d8',
      botColor: isDark ? '#54d3c0' : '#63dac8',
    },
    {
      apexY: 59,
      baseY: 97,
      halfW: 28,
      radius: 4.4,
      topColor: isDark ? '#74ebd9' : '#82ecdc',
      botColor: isDark ? '#5ad8c5' : '#68decb',
    },
    {
      apexY: 45,
      baseY: 79.5,
      halfW: 21.5,
      radius: 4.0,
      topColor: isDark ? '#7ef0de' : '#8bf0e0',
      botColor: isDark ? '#62decb' : '#70e2d0',
    },
    {
      apexY: 32.5,
      baseY: 61.5,
      halfW: 15,
      radius: 3.6,
      topColor: isDark ? '#8cf5e5' : '#95f3e4',
      botColor: isDark ? '#6be3d0' : '#77e6d4',
    },
  ];

  for (let i = 0; i < tiers.length; i++) {
    const tier = tiers[i];

    // Cast soft flat editorial tier shadow onto the tier below
    if (i > 0) {
      const shadowY = tier.baseY + 3.2;
      const shadowHalfW = tier.halfW * 0.94;
      traceRoundedPolygon(
        ctx,
        [
          [cx, tier.apexY + 4],
          [cx + shadowHalfW, shadowY],
          [cx - shadowHalfW, shadowY],
        ],
        tier.radius,
      );
      ctx.fillStyle = isDark ? 'rgba(30, 140, 126, 0.24)' : 'rgba(56, 178, 162, 0.16)';
      ctx.fill();
    }

    const grad = ctx.createLinearGradient(cx - tier.halfW * 0.3, tier.apexY, cx + tier.halfW * 0.4, tier.baseY);
    grad.addColorStop(0, tier.topColor);
    grad.addColorStop(1, tier.botColor);

    traceRoundedPolygon(
      ctx,
      [
        [cx, tier.apexY],
        [cx + tier.halfW, tier.baseY],
        [cx - tier.halfW, tier.baseY],
      ],
      tier.radius,
    );
    ctx.fillStyle = grad;
    ctx.fill();
  }

  // 3. Draped white/cream string-light garlands & twinkling pendant teardrop bulbs
  if (lightsReveal > 0.01) {
    ctx.save();
    ctx.globalAlpha = stageAlpha * lightsReveal;

    for (const strand of TREE_GARLANDS) {
      const p0: [number, number] = [cx + strand.p0[0], strand.p0[1]];
      const cp: [number, number] = [cx + strand.cp[0], strand.cp[1]];
      const p1: [number, number] = [cx + strand.p1[0], strand.p1[1]];

      ctx.strokeStyle = isDark ? 'rgba(245, 252, 250, 0.78)' : 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth = 0.95;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p0[0], p0[1]);
      ctx.quadraticCurveTo(cp[0], cp[1], p1[0], p1[1]);
      ctx.stroke();

      for (const b of strand.bulbs) {
        const [bx, by] = evalQuad(p0, cp, p1, b.u);
        const wave = 0.5 + 0.5 * Math.sin(t * b.freq + b.phase);
        const brightness = clamp01(0.28 + 0.58 * Math.pow(wave, 1.45) + peakBoost * 0.2);
        drawPendantFairyBulb(ctx, bx, by, b.tilt, palette[b.tone], brightness, isDark);
      }
    }

    // 4. Inner foliage sparkles & floating pastel motes (02 · Alternating Twinkle -> 03 · Peak Shimmer)
    for (const mote of AMBIENT_TREE_MOTES) {
      const pulse = 0.5 + 0.5 * Math.sin(t * mote.freq + mote.phase);
      const moteAlpha = clamp01((pulse - 0.2) / 0.8) * (0.45 + 0.55 * peakBoost);
      if (moteAlpha <= 0.02) continue;

      const mx = cx + mote.dx;
      const my = mote.y + Math.sin(t * 1.6 + mote.phase) * 1.1;
      const fill = mote.tone === 'white'
        ? `rgba(255, 255, 255, ${(moteAlpha * 0.95).toFixed(3)})`
        : rgba(palette[mote.tone], moteAlpha * 0.88);

      if (mote.kind === 'star') {
        drawConcaveFourStar(ctx, mx, my, mote.r * (0.82 + 0.26 * pulse), 0, fill, 0.25);
      } else {
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.arc(mx, my, mote.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  // 5. Rounded puffy 4-point Lemon-Cream Top Star + warm radial shimmer halo
  const starY = 29;
  const starPulse = 0.86 + 0.14 * Math.sin(t * 3.2) + peakBoost * 0.08;
  const lemonRgb = palette.lemon;

  const haloR = (10 + peakBoost * 5.5) * starPulse;
  const starHalo = ctx.createRadialGradient(cx, starY, 0, cx, starY, haloR);
  starHalo.addColorStop(0, rgba(lemonRgb, (isDark ? 0.56 : 0.42) * (0.6 + 0.4 * lightsReveal)));
  starHalo.addColorStop(1, rgba(lemonRgb, 0));
  ctx.fillStyle = starHalo;
  ctx.beginPath();
  ctx.arc(cx, starY, haloR, 0, Math.PI * 2);
  ctx.fill();

  const sr = 7.6 * starPulse;
  traceRoundedPolygon(
    ctx,
    [
      [cx, starY - sr],
      [cx + sr * 0.3, starY - sr * 0.3],
      [cx + sr, starY],
      [cx + sr * 0.3, starY + sr * 0.3],
      [cx, starY + sr],
      [cx - sr * 0.3, starY + sr * 0.3],
      [cx - sr, starY],
      [cx - sr * 0.3, starY - sr * 0.3],
    ],
    1.5,
  );
  const starGrad = ctx.createLinearGradient(cx - sr * 0.5, starY - sr, cx + sr * 0.5, starY + sr);
  starGrad.addColorStop(0, '#ffe896');
  starGrad.addColorStop(1, '#ffd064');
  ctx.fillStyle = starGrad;
  ctx.fill();

  ctx.restore();
}

// ============================================================================
// 3. LUNAR NEW YEAR ('springFestival'): Nano Banana Firecracker + Confetti
//    (01 · SPARK paired 3D-ellipse tilted pastel pink firecrackers
//     -> 02 · POP warm cream glow + pink halo ring + teardrop radial rays
//     -> 03 · DRIFT curly S-wave serpentine ribbons, confetti chips, stars & dots)
// ============================================================================
interface TeardropRaySpec {
  angle: number;
  innerR: number;
  outerR: number;
  headRadius: number;
  tone: MacaronColorKey;
}

interface DriftPieceSpec {
  angle: number;
  speed: number;
  drag: number;
  gravity: number;
  swayAmp: number;
  swayFreq: number;
  rot0: number;
  rotSpeed: number;
  phase: number;
  kind: 'streamer' | 'chip' | 'star' | 'dot';
  size: number;
  tone: MacaronColorKey;
  life: number;
}

const POP_RAYS: TeardropRaySpec[] = (() => {
  const tones: MacaronColorKey[] = ['pink', 'mint', 'lavender', 'peach', 'sky', 'lemon'];
  const list: TeardropRaySpec[] = [];
  const total = 16;
  for (let i = 0; i < total; i++) {
    const isLong = i % 2 === 0;
    list.push({
      angle: (i / total) * Math.PI * 2 - Math.PI / 2,
      innerR: isLong ? 11 : 14,
      outerR: isLong ? 30 : 24,
      headRadius: isLong ? 1.55 : 1.15,
      tone: tones[i % tones.length],
    });
  }
  return list;
})();

const POP_CONF_ITEMS: DriftPieceSpec[] = (() => {
  const tones: MacaronColorKey[] = ['pink', 'lavender', 'mint', 'peach', 'sky', 'lemon'];
  const kinds: Array<DriftPieceSpec['kind']> = [
    'streamer', 'star', 'chip', 'dot',
    'streamer', 'chip', 'star', 'dot',
    'streamer', 'dot', 'chip', 'star',
  ];
  const list: DriftPieceSpec[] = [];
  const pseudo = (i: number) => {
    const x = Math.sin((i + 23) * 91.7 + 197.3) * 43758.5453;
    return x - Math.floor(x);
  };

  const count = 28;
  for (let i = 0; i < count; i++) {
    const r1 = pseudo(i * 4 + 1);
    const r2 = pseudo(i * 4 + 2);
    const r3 = pseudo(i * 4 + 3);
    const r4 = pseudo(i * 4 + 4);
    const kind = kinds[i % kinds.length];

    // Spread radially all around the pop center, slightly favoring upward & wide arcs
    const baseAngle = (i / count) * Math.PI * 2 + (r1 - 0.5) * 0.25;
    const upwardBias = Math.sin(baseAngle) > 0.35 ? -Math.abs(Math.sin(baseAngle)) * 0.55 : 0;
    const angle = baseAngle + upwardBias;
    const speed = kind === 'streamer' ? 76 + r2 * 64 : 68 + r2 * 76;

    list.push({
      angle,
      speed,
      drag: 3.3 + r3 * 0.85,
      gravity: kind === 'streamer' ? 14.5 + r4 * 4.5 : 16.5 + r4 * 6,
      swayAmp: kind === 'streamer' ? 5.5 + r1 * 4.5 : 3.6 + r1 * 3.8,
      swayFreq: 2.0 + r2 * 1.5,
      rot0: (r1 - 0.5) * 1.4,
      rotSpeed: (r3 - 0.5) * (kind === 'streamer' ? 1.8 : 3.2),
      phase: r4 * Math.PI * 2,
      kind,
      size: kind === 'streamer'
        ? 11.5 + r2 * 4.5
        : kind === 'chip'
          ? 4.6 + r2 * 1.6
          : kind === 'star'
            ? 2.8 + r2 * 1.1
            : 1.5 + r2 * 0.8,
      tone: tones[i % tones.length],
      life: 3.2 + r4 * 0.9,
    });
  }
  return list;
})();

/**
 * Draws a single 3D-perspective lineless pastel pink firecracker cylinder with curved cream bands
 * matching Panel `01 · SPARK` of Nano Banana's concept sheet.
 */
function drawSinglePastelCylinder(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  tiltRad: number,
  scale: number,
  hasActiveSpark: boolean,
  fuseProgress: number,
  t: number,
  palette: Record<MacaronColorKey, RGB>,
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(tiltRad);
  ctx.scale(scale, scale);

  const rx = 7.4;   // cylinder half-width
  const ry = 2.4;   // perspective ellipse vertical radius
  const halfH = 15; // cylinder half-height

  // 1. Main lineless strawberry-pink cylinder body with rounded bottom ellipse
  const bodyGrad = ctx.createLinearGradient(-rx, 0, rx, 0);
  bodyGrad.addColorStop(0, '#ff86a6');
  bodyGrad.addColorStop(0.55, '#ff7296');
  bodyGrad.addColorStop(1, '#f46086');

  ctx.beginPath();
  ctx.moveTo(-rx, -halfH);
  ctx.lineTo(-rx, halfH);
  ctx.ellipse(0, halfH, rx, ry, 0, Math.PI, 0, true);
  ctx.lineTo(rx, -halfH);
  ctx.closePath();
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  // 2. Soft glossy vertical highlight bar on the left side
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  traceRoundedRect(ctx, -rx + 2.1, -halfH + 2, 2.1, halfH * 2 - 3.5, 1.05);
  ctx.fill();

  // 3. Upper & lower curved lemon-cream decorative bands following cylinder ellipse
  const drawCurvedBand = (bandY: number, bandThick: number) => {
    ctx.beginPath();
    ctx.ellipse(0, bandY, rx, ry, 0, 0, Math.PI, false);
    ctx.ellipse(0, bandY + bandThick, rx, ry, 0, Math.PI, 0, true);
    ctx.closePath();
    ctx.fillStyle = '#ffe07d';
    ctx.fill();
  };
  drawCurvedBand(-halfH + 2.8, 2.5);
  drawCurvedBand(halfH - 5.6, 2.5);

  // 4. Lighter rose-pink 3D top face ellipse + subtle rim
  ctx.beginPath();
  ctx.ellipse(0, -halfH, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#ffa8c0';
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(0, -halfH, rx * 0.22, ry * 0.25, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(218, 92, 126, 0.45)';
  ctx.fill();

  // 5. Warm cream curved fuse cord
  const fuseRemain = hasActiveSpark ? 1 - fuseProgress * 0.55 : 0.85;
  const endX = 4.6 * fuseRemain;
  const endY = -halfH - 9.5 * fuseRemain;
  ctx.strokeStyle = '#f3d39c';
  ctx.lineWidth = 1.35;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -halfH);
  ctx.quadraticCurveTo(0.8, -halfH - 6.2 * fuseRemain, endX, endY);
  ctx.stroke();

  // 6. Active concave 4-point lemon-cream star spark + micro companion sparkles (`01 · SPARK`)
  if (hasActiveSpark) {
    const lemonRgb = palette.lemon;
    const pulse = 0.88 + 0.18 * Math.sin(t * 26);

    const halo = ctx.createRadialGradient(endX, endY, 0, endX, endY, 8 * pulse);
    halo.addColorStop(0, rgba(lemonRgb, 0.65));
    halo.addColorStop(1, rgba(lemonRgb, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(endX, endY, 8 * pulse, 0, Math.PI * 2);
    ctx.fill();

    drawConcaveFourStar(ctx, endX, endY, 6.2 * pulse, -tiltRad * 0.6, '#ffe078', 0.24);
    drawConcaveFourStar(ctx, endX, endY, 3.1 * pulse, -tiltRad * 0.6, '#fffdf4', 0.26);

    // Companion micro star & sizzling dots
    const subPulse = 0.5 + 0.5 * Math.sin(t * 20 + 1.2);
    drawConcaveFourStar(
      ctx,
      endX + 5.6,
      endY - 3.6,
      2.3 * (0.7 + 0.4 * subPulse),
      -tiltRad,
      '#ffe282',
      0.26,
    );
    ctx.fillStyle = '#ffe282';
    ctx.beginPath();
    ctx.arc(endX - 4.2, endY - 3.8, 0.9, 0, Math.PI * 2);
    ctx.arc(endX + 4.8, endY + 2.8, 0.75, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Draws a two-tone curly S-wave serpentine ribbon streamer (`03 · DRIFT` in Nano Banana sheet).
 */
function drawCurlySerpentineStreamer(
  ctx: CanvasRenderingContext2D,
  len: number,
  rgb: RGB,
  alpha: number,
  flutterPhase: number,
) {
  const half = len * 0.5;
  const amp = len * 0.22;
  const ribbonW = 2.35;
  const twist = Math.sin(flutterPhase) * 0.25;

  // Back fold (slightly deeper macaron shade)
  const darker: RGB = [
    Math.max(0, rgb[0] - 24),
    Math.max(0, rgb[1] - 24),
    Math.max(0, rgb[2] - 18),
  ];

  // Upper S-loop segment
  ctx.lineCap = 'round';
  ctx.lineWidth = ribbonW;
  ctx.strokeStyle = rgba(darker, alpha * 0.88);
  ctx.beginPath();
  ctx.moveTo(-amp * 0.4, -half);
  ctx.bezierCurveTo(
    amp * (1.25 + twist),
    -half * 0.52,
    -amp * (1.25 - twist),
    -half * 0.08,
    0,
    0,
  );
  ctx.stroke();

  // Lower S-loop segment (lighter luminous pastel front face)
  const lighter: RGB = [
    Math.min(255, rgb[0] + 14),
    Math.min(255, rgb[1] + 14),
    Math.min(255, rgb[2] + 14),
  ];
  ctx.lineWidth = ribbonW * 1.05;
  ctx.strokeStyle = rgba(lighter, alpha * 0.96);
  ctx.beginPath();
  ctx.moveTo(0, -0.4);
  ctx.bezierCurveTo(
    amp * (1.28 - twist),
    half * 0.16,
    -amp * (1.22 + twist),
    half * 0.62,
    amp * 0.45,
    half,
  );
  ctx.stroke();
}

function drawTaperedTeardropRay(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  angle: number,
  rInner: number,
  rOuter: number,
  headR: number,
  fillStyle: string,
) {
  if (rOuter <= rInner + 0.5) return;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.fillStyle = fillStyle;

  ctx.beginPath();
  ctx.moveTo(rInner, -0.32);
  ctx.lineTo(rOuter - headR, -headR);
  ctx.arc(rOuter - headR, 0, headR, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(rInner, 0.32);
  ctx.arc(rInner, 0, 0.32, Math.PI / 2, -Math.PI / 2);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function renderSpringFirecrackerConfetti(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  isDark: boolean,
) {
  ctx.clearRect(0, 0, w, h);
  ctx.save();

  const palette = isDark ? MACARON_DARK : MACARON_LIGHT;
  const popTime = 1.05;
  const burstCx = 62;
  const burstCy = 68;

  // =========================================================================
  // 01 · SPARK (0.0s -> 1.05s): Paired tilted pastel pink & cream firecrackers
  // =========================================================================
  if (t < popTime + 0.05) {
    const enter = smoothstep(0, 0.28, t);
    const exit = 1 - smoothstep(popTime - 0.06, popTime + 0.05, t);
    const pairAlpha = enter * exit;
    if (pairAlpha > 0.01) {
      const fuseProgress = clamp01(t / popTime);
      const anticipateScale = 1 + Math.pow(fuseProgress, 3.2) * 0.09;
      const microTremor = Math.sin(t * 38) * Math.pow(fuseProgress, 2) * 0.035;

      ctx.save();
      ctx.globalAlpha = pairAlpha;

      // Left (upper-back) sparking firecracker + Right (lower-front) companion firecracker
      drawSinglePastelCylinder(
        ctx,
        53,
        74,
        0.31 + microTremor,
        0.96 * anticipateScale,
        true,
        fuseProgress,
        t,
        palette,
      );
      drawSinglePastelCylinder(
        ctx,
        68,
        82,
        0.31 - microTremor * 0.7,
        0.96 * anticipateScale,
        false,
        fuseProgress,
        t,
        palette,
      );

      ctx.restore();
    }
  }

  // =========================================================================
  // 02 · POP (1.05s -> 1.68s): Luminous cream core, pastel pink halo & teardrop rays
  // =========================================================================
  if (t >= popTime) {
    const tau = t - popTime;

    if (tau < 0.65) {
      const p = tau / 0.65;
      const popEase = easeOutCubic(clamp01(tau / 0.34));
      const popFade = 1 - smoothstep(0.24, 0.65, tau);

      // Soft translucent strawberry-pink outer halo ring (exact `02 · POP` motif!)
      const haloR = 11 + popEase * 12;
      ctx.strokeStyle = rgba(palette.pink, popFade * (isDark ? 0.36 : 0.28));
      ctx.lineWidth = 3.8 * (1 - p * 0.35);
      ctx.beginPath();
      ctx.arc(burstCx, burstCy, haloR, 0, Math.PI * 2);
      ctx.stroke();

      // Warm lemon-cream radial glow + crisp white circular center
      const coreGlow = ctx.createRadialGradient(burstCx, burstCy, 2, burstCx, burstCy, haloR * 0.96);
      coreGlow.addColorStop(0, `rgba(255, 255, 255, ${(popFade * 0.95).toFixed(3)})`);
      coreGlow.addColorStop(0.42, rgba(palette.lemon, popFade * (isDark ? 0.56 : 0.48)));
      coreGlow.addColorStop(1, rgba(palette.lemon, 0));
      ctx.fillStyle = coreGlow;
      ctx.beginPath();
      ctx.arc(burstCx, burstCy, haloR * 0.96, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = `rgba(255, 255, 255, ${(popFade * 0.92).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(burstCx, burstCy, 5.4 * (1 - p * 0.4), 0, Math.PI * 2);
      ctx.fill();

      // Teardrop radial burst rays shooting outward symmetrically
      for (const ray of POP_RAYS) {
        const rIn = ray.innerR * (0.45 + 0.85 * popEase);
        const rOut = ray.outerR * (0.42 + 0.82 * popEase);
        drawTaperedTeardropRay(
          ctx,
          burstCx,
          burstCy,
          ray.angle,
          rIn,
          rOut,
          ray.headRadius * (1 - p * 0.25),
          rgba(palette[ray.tone], popFade * 0.94),
        );
      }
    }

    // =======================================================================
    // 03 · DRIFT (1.08s -> 5.1s): Curly S-wave serpentine ribbons, chips, stars & dots
    // =======================================================================
    for (const item of POP_CONF_ITEMS) {
      if (tau > item.life) continue;
      const lifeRatio = tau / item.life;
      const alpha = smoothstep(0.02, 0.16, tau) * (1 - smoothstep(0.62, 1.0, lifeRatio));
      if (alpha <= 0.01) continue;

      const s = (1 - Math.exp(-item.drag * tau)) / item.drag;
      const vx = Math.cos(item.angle) * item.speed;
      const vy = Math.sin(item.angle) * item.speed;

      const flutter = smoothstep(0.1, 0.5, tau);
      const swayX = Math.sin(tau * item.swayFreq + item.phase) * item.swayAmp * flutter;

      const px = burstCx + vx * s + swayX;
      const py = burstCy + vy * s + item.gravity * (tau - s);
      if (py > h + 14) continue;

      const toneRgb = palette[item.tone];
      const rot = item.rot0 + tau * item.rotSpeed + Math.sin(tau * item.swayFreq + item.phase) * 0.25;

      if (item.kind === 'streamer') {
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(rot);
        drawCurlySerpentineStreamer(ctx, item.size, toneRgb, alpha, tau * 3.4 + item.phase);
        ctx.restore();
      } else if (item.kind === 'chip') {
        // Curved pastel confetti arc chip
        const tumble = 0.45 + 0.55 * Math.abs(Math.cos(tau * 3.8 + item.phase));
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(rot);
        ctx.scale(1, tumble);
        ctx.strokeStyle = rgba(toneRgb, alpha * 0.92);
        ctx.lineWidth = 2.1;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, item.size * 0.7, item.size * 0.85, -Math.PI * 0.68, -Math.PI * 0.32);
        ctx.stroke();
        ctx.restore();
      } else if (item.kind === 'star') {
        drawConcaveFourStar(ctx, px, py, item.size, rot * 0.5, rgba(toneRgb, alpha * 0.94), 0.25);
      } else {
        ctx.fillStyle = rgba(toneRgb, alpha * 0.88);
        ctx.beginPath();
        ctx.arc(px, py, item.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  ctx.restore();
}

// ============================================================================
// 4. WINTER SNOWFALL ('winter'): Nano Banana 3-Layer Diagonal Pastel Snowflakes
//    - Layer 1 (Foreground): Crisp double-chevron 6-axis geometric snow crystals
//    - Layer 2 (Midground):  6-point minimalist star-flakes & 4-tick gap crosses
//    - Layer 3 (Background): Flat translucent pastel bokeh snow dots
// ============================================================================
interface WinterDriftSpec {
  spawnTime: number;
  life: number;
  x0: number;
  y0: number;
  vx: number;
  vy: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  radius: number;
  rotSpeed: number;
  tone: MacaronColorKey;
  layer: 'heroCrystal' | 'starFlake' | 'crossTick' | 'bokehDot';
}

const WINTER_SNOW_LAYERS: WinterDriftSpec[] = [
  // 03 / Background: Flat translucent pastel bokeh snow dots (blush pink, ice mint, sea-salt blue)
  { spawnTime: 0.05, life: 6.2, x0: 82, y0: 16, vx: -6.5, vy: 15.5, swayAmp: 3.0, swayFreq: 1.0, phase: 0.5, radius: 2.9, rotSpeed: 0, tone: 'pink', layer: 'bokehDot' },
  { spawnTime: 0.35, life: 6.0, x0: 118, y0: 36, vx: -7.0, vy: 15.0, swayAmp: 2.8, swayFreq: 0.95, phase: 2.1, radius: 3.6, rotSpeed: 0, tone: 'mint', layer: 'bokehDot' },
  { spawnTime: 0.8, life: 5.9, x0: 54, y0: 12, vx: -6.0, vy: 16.0, swayAmp: 3.2, swayFreq: 1.1, phase: 3.6, radius: 2.3, rotSpeed: 0, tone: 'sky', layer: 'bokehDot' },
  { spawnTime: 1.3, life: 5.7, x0: 102, y0: 10, vx: -6.8, vy: 15.8, swayAmp: 2.6, swayFreq: 1.05, phase: 1.2, radius: 2.6, rotSpeed: 0, tone: 'pink', layer: 'bokehDot' },
  { spawnTime: 1.85, life: 5.4, x0: 68, y0: 10, vx: -6.2, vy: 16.2, swayAmp: 3.1, swayFreq: 0.98, phase: 4.2, radius: 3.2, rotSpeed: 0, tone: 'sky', layer: 'bokehDot' },
  { spawnTime: 2.35, life: 5.0, x0: 114, y0: 18, vx: -6.6, vy: 15.6, swayAmp: 2.9, swayFreq: 1.08, phase: 2.7, radius: 2.5, rotSpeed: 0, tone: 'mint', layer: 'bokehDot' },

  // 02 / Midground: Taro lavender 6-point star-flakes & separated 4-tick crosses
  { spawnTime: 0.1, life: 5.9, x0: 94, y0: 20, vx: -8.2, vy: 18.2, swayAmp: 4.2, swayFreq: 1.2, phase: 1.1, radius: 5.6, rotSpeed: 0.32, tone: 'lavender', layer: 'starFlake' },
  { spawnTime: 0.55, life: 5.7, x0: 58, y0: 26, vx: -7.5, vy: 17.6, swayAmp: 3.8, swayFreq: 1.15, phase: 2.9, radius: 4.2, rotSpeed: -0.28, tone: 'lavender', layer: 'crossTick' },
  { spawnTime: 1.15, life: 5.6, x0: 116, y0: 14, vx: -8.5, vy: 18.6, swayAmp: 4.4, swayFreq: 1.25, phase: 0.4, radius: 5.2, rotSpeed: -0.35, tone: 'lavender', layer: 'starFlake' },
  { spawnTime: 1.65, life: 5.3, x0: 84, y0: 12, vx: -7.8, vy: 18.0, swayAmp: 3.6, swayFreq: 1.18, phase: 3.8, radius: 3.6, rotSpeed: 0, tone: 'mint', layer: 'crossTick' },
  { spawnTime: 2.15, life: 4.9, x0: 46, y0: 14, vx: -7.2, vy: 18.4, swayAmp: 4.0, swayFreq: 1.22, phase: 2.0, radius: 4.8, rotSpeed: 0.3, tone: 'lavender', layer: 'starFlake' },

  // 01 / Foreground: Hero 6-axis double-chevron geometric crystals (sea-salt blue & ice mint)
  { spawnTime: 0.0, life: 5.8, x0: 110, y0: 14, vx: -10.5, vy: 19.5, swayAmp: 5.2, swayFreq: 1.15, phase: 0.3, radius: 13.5, rotSpeed: 0.24, tone: 'sky', layer: 'heroCrystal' },
  { spawnTime: 0.32, life: 5.7, x0: 66, y0: 16, vx: -9.4, vy: 18.8, swayAmp: 4.8, swayFreq: 1.25, phase: 1.9, radius: 9.2, rotSpeed: -0.28, tone: 'mint', layer: 'heroCrystal' },
  { spawnTime: 1.55, life: 5.4, x0: 118, y0: 22, vx: -10.2, vy: 19.2, swayAmp: 5.0, swayFreq: 1.18, phase: 3.3, radius: 11.2, rotSpeed: -0.22, tone: 'sky', layer: 'heroCrystal' },
  { spawnTime: 2.25, life: 4.8, x0: 82, y0: 10, vx: -9.0, vy: 19.6, swayAmp: 4.5, swayFreq: 1.22, phase: 0.9, radius: 8.6, rotSpeed: 0.26, tone: 'mint', layer: 'heroCrystal' },
];

/**
 * Layer 01: Crisp double-chevron 6-axis geometric crystal (exact Nano Banana geometry).
 */
function drawDoubleChevronCrystal(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  rot: number,
  rgb: RGB,
  alpha: number,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.strokeStyle = rgba(rgb, alpha);
  ctx.lineWidth = r >= 11 ? 1.35 : 1.15;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const sin60 = 0.866;
  const cos60 = 0.5;

  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const px = -sa;
    const py = ca;

    // Main axis spoke
    ctx.moveTo(0, 0);
    ctx.lineTo(ca * r, sa * r);

    // Outer & inner 60-degree V-chevrons
    const chevrons: ReadonlyArray<readonly [number, number]> = [
      [0.66 * r, 0.34 * r],
      [0.36 * r, 0.28 * r],
    ];
    for (const [dist, branchLen] of chevrons) {
      const bx = ca * dist;
      const by = sa * dist;
      const tip1x = bx + (ca * cos60 + px * sin60) * branchLen;
      const tip1y = by + (sa * cos60 + py * sin60) * branchLen;
      const tip2x = bx + (ca * cos60 - px * sin60) * branchLen;
      const tip2y = by + (sa * cos60 - py * sin60) * branchLen;

      ctx.moveTo(tip1x, tip1y);
      ctx.lineTo(bx, by);
      ctx.lineTo(tip2x, tip2y);
    }
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * Layer 02a: Midground 6-point star-flake (`*` with delicate outer V-ticks).
 */
function drawMidgroundStarFlake(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  rot: number,
  rgb: RGB,
  alpha: number,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.strokeStyle = rgba(rgb, alpha);
  ctx.lineWidth = 1.05;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const px = -sa;
    const py = ca;

    ctx.moveTo(0, 0);
    ctx.lineTo(ca * r, sa * r);

    if (r >= 5.0) {
      const bx = ca * r * 0.58;
      const by = sa * r * 0.58;
      const bl = r * 0.34;
      ctx.moveTo(bx + (ca * 0.5 + px * 0.866) * bl, by + (sa * 0.5 + py * 0.866) * bl);
      ctx.lineTo(bx, by);
      ctx.lineTo(bx + (ca * 0.5 - px * 0.866) * bl, by + (sa * 0.5 - py * 0.866) * bl);
    }
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * Layer 02b: Separated 4-tick editorial cross (`+` with open center gap from Nano Banana sheet).
 */
function drawSeparatedCrossTick(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  rgb: RGB,
  alpha: number,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = rgba(rgb, alpha);
  ctx.lineWidth = 1.0;
  ctx.lineCap = 'round';

  const gap = r * 0.36;
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.lineTo(0, -gap);
  ctx.moveTo(0, gap);
  ctx.lineTo(0, r);
  ctx.moveTo(-r, 0);
  ctx.lineTo(-gap, 0);
  ctx.moveTo(gap, 0);
  ctx.lineTo(r, 0);
  ctx.stroke();
  ctx.restore();
}

function renderWinterSnowfall(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  isDark: boolean,
) {
  ctx.clearRect(0, 0, w, h);
  ctx.save();

  const palette = isDark ? MACARON_DARK : MACARON_LIGHT;

  for (const f of WINTER_SNOW_LAYERS) {
    const tau = t - f.spawnTime;
    if (tau < 0 || tau > f.life) continue;
    const progress = tau / f.life;
    const y = f.y0 + tau * f.vy;
    if (y > h + 16) continue;

    const alpha = smoothstep(0, 0.15, progress)
      * (1 - smoothstep(0.74, 1.0, progress))
      * (1 - smoothstep(h - 20, h + 4, y));
    if (alpha <= 0.01) continue;

    const x = f.x0 + tau * f.vx + Math.sin(tau * f.swayFreq + f.phase) * f.swayAmp;
    if (x < -18 || x > w + 18) continue;

    const rgb = palette[f.tone];

    if (f.layer === 'heroCrystal') {
      drawDoubleChevronCrystal(
        ctx,
        x,
        y,
        f.radius,
        tau * f.rotSpeed + f.phase,
        rgb,
        alpha * (isDark ? 0.92 : 0.88),
      );
    } else if (f.layer === 'starFlake') {
      drawMidgroundStarFlake(
        ctx,
        x,
        y,
        f.radius,
        tau * f.rotSpeed + f.phase,
        rgb,
        alpha * (isDark ? 0.88 : 0.84),
      );
    } else if (f.layer === 'crossTick') {
      drawSeparatedCrossTick(
        ctx,
        x,
        y,
        f.radius,
        rgb,
        alpha * (isDark ? 0.84 : 0.78),
      );
    } else {
      // Crisp flat pastel bokeh circle (no muddy gradient blur)
      ctx.fillStyle = rgba(rgb, alpha * (isDark ? 0.44 : 0.42));
      ctx.beginPath();
      ctx.arc(x, y, f.radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

// ============================================================================
// Lifecycle & Periodic Loop Controller (0% CPU during quiet interval)
// ============================================================================
const SCENE_CONFIG: Record<
  CanvasSeasonalTheme,
  { activeDuration: number; cyclePeriod: number; staticSnapshotTime: number }
> = {
  newYear: { activeDuration: 4.5, cyclePeriod: 18, staticSnapshotTime: 1.55 },
  christmas: { activeDuration: 7.5, cyclePeriod: 20, staticSnapshotTime: 2.6 },
  springFestival: { activeDuration: 5.2, cyclePeriod: 18, staticSnapshotTime: 1.65 },
  winter: { activeDuration: 7.4, cyclePeriod: 20, staticSnapshotTime: 2.4 },
};

export const SeasonalCanvasStage: React.FC<{ variant?: 'sidebar' | 'sidepanel' }> = ({
  variant = 'sidebar',
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [activeTheme, setActiveTheme] = useState<CanvasSeasonalTheme | undefined>(() => {
    if (typeof document === 'undefined') return undefined;
    const current = document.documentElement.dataset.seasonal;
    return isCanvasTheme(current) ? current : undefined;
  });
  const [isDark, setIsDark] = useState<boolean>(() => (
    typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark'
  ));

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const root = document.documentElement;
    const syncAttributes = () => {
      const seasonal = root.dataset.seasonal;
      setActiveTheme(isCanvasTheme(seasonal) ? seasonal : undefined);
      setIsDark(root.dataset.theme === 'dark');
    };
    syncAttributes();

    const observer = new MutationObserver(syncAttributes);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ['data-seasonal', 'data-theme'],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!activeTheme) return undefined;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const logicalWidth = variant === 'sidepanel' ? 168 : 132;
    const logicalHeight = 136;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);

    canvas.width = Math.round(logicalWidth * dpr);
    canvas.height = Math.round(logicalHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const drawAt = (elapsedSec: number) => {
      switch (activeTheme) {
        case 'newYear':
          renderNewYearFireworks(ctx, logicalWidth, logicalHeight, elapsedSec, isDark);
          break;
        case 'christmas':
          renderChristmasTree(ctx, logicalWidth, logicalHeight, elapsedSec, isDark);
          break;
        case 'springFestival':
          renderSpringFirecrackerConfetti(ctx, logicalWidth, logicalHeight, elapsedSec, isDark);
          break;
        case 'winter':
          renderWinterSnowfall(ctx, logicalWidth, logicalHeight, elapsedSec, isDark);
          break;
      }
    };

    const config = SCENE_CONFIG[activeTheme];
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reducedMotion) {
      drawAt(config.staticSnapshotTime);
      return () => {
        ctx.clearRect(0, 0, logicalWidth, logicalHeight);
      };
    }

    let rafId: number | undefined;
    let timerId: number | undefined;
    let cycleStartMs = 0;

    const stopLoop = () => {
      if (rafId !== undefined) {
        window.cancelAnimationFrame(rafId);
        rafId = undefined;
      }
      if (timerId !== undefined) {
        window.clearTimeout(timerId);
        timerId = undefined;
      }
    };

    const startCycle = () => {
      stopLoop();
      if (document.hidden) return;
      cycleStartMs = performance.now();

      const tick = (nowMs: number) => {
        const elapsedSec = (nowMs - cycleStartMs) / 1000;
        if (elapsedSec <= config.activeDuration) {
          drawAt(elapsedSec);
          rafId = window.requestAnimationFrame(tick);
        } else {
          ctx.clearRect(0, 0, logicalWidth, logicalHeight);
          rafId = undefined;
          const restMs = Math.max(2000, (config.cyclePeriod - config.activeDuration) * 1000);
          timerId = window.setTimeout(startCycle, restMs);
        }
      };

      rafId = window.requestAnimationFrame(tick);
    };

    timerId = window.setTimeout(startCycle, 550);

    const handleVisibility = () => {
      if (document.hidden) {
        stopLoop();
        ctx.clearRect(0, 0, logicalWidth, logicalHeight);
      } else {
        timerId = window.setTimeout(startCycle, 450);
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      stopLoop();
      document.removeEventListener('visibilitychange', handleVisibility);
      ctx.clearRect(0, 0, logicalWidth, logicalHeight);
    };
  }, [activeTheme, isDark, variant]);

  if (!activeTheme) return null;

  return (
    <div
      className={`seasonal-corner-stage seasonal-canvas-stage is-${variant} is-${activeTheme}`}
      aria-hidden="true"
    >
      <div className="seasonal-canvas-ambient" />
      <canvas
        ref={canvasRef}
        className="seasonal-canvas-element"
      />
    </div>
  );
};
