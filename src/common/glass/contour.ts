export interface GlassContour {
  depth: number;
  nx: number;
  ny: number;
}

/** Convert a computed convex CSS corner-shape to its Cartesian exponent. */
export function glassCornerExponent(shape: string): number {
  if (shape === 'squircle') return 4;
  const parameter = /^superellipse\((\d+(?:\.\d+)?)\)$/.exec(shape)?.[1];
  return parameter === undefined ? 2 : 2 ** Number(parameter);
}

export function glassContour(x: number, y: number, width: number, height: number, radius: number, exponent: number): GlassContour {
  const r = Math.max(.01, Math.min(radius, width / 2, height / 2));
  const vx = x - Math.max(r, Math.min(width - r, x));
  const vy = y - Math.max(r, Math.min(height - r, y));
  if (!vx && !vy) return { depth: Math.min(x, y, width - x, height - y), nx: 0, ny: 0 };
  const ax = Math.abs(vx) / r, ay = Math.abs(vy) / r;
  const q = Math.pow(Math.pow(ax, exponent) + Math.pow(ay, exponent), 1 / exponent);
  const gx = Math.sign(vx) * Math.pow(ax / q, exponent - 1);
  const gy = Math.sign(vy) * Math.pow(ay / q, exponent - 1);
  const length = Math.hypot(gx, gy);
  return { depth: (1 - q) * r / length, nx: gx / length, ny: gy / length };
}
