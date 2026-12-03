import { packedFieldPng, UNPACK } from './vendor/maps';
import { glassContour, glassCornerExponent } from './contour';
import { glassRimLight, liquidGlassSample, normalizeLiquidGlassField, RIM_LIGHT_DEPTH } from './shader';

// Only Chromium renders SVG references in backdrop-filter. UA data can be absent on HTTP pages.
export const supportsRefraction = typeof navigator !== 'undefined'
  && ('userAgentData' in navigator || /\bChrom(?:e|ium)\//.test(navigator.userAgent))
  && typeof CSS !== 'undefined' && CSS.supports('backdrop-filter', 'url(#ta-glass-lens)')
  && typeof ResizeObserver !== 'undefined';
let sequence = 0;
const fields = new Map<string, { scale: number; map: string; rim?: string }>();

function rimMask(width: number, height: number, radius: number, exponent: number, pixelRatio: number) {
  const density = Math.min(pixelRatio, Math.sqrt(1_100_000 / (width * height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * density));
  canvas.height = Math.max(1, Math.round(height * density));
  const context = canvas.getContext('2d');
  if (!context) return undefined;
  const bitmap = context.createImageData(canvas.width, canvas.height);
  const pixelHeight = height / canvas.height;
  const bandRows = Math.min(Math.ceil(canvas.height / 2), Math.ceil((radius + RIM_LIGHT_DEPTH) / pixelHeight));
  // The top and bottom light have the same profile. Skip the middle rows.
  for (let y = 0; y < bandRows; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const point = glassContour((x + .5) * width / canvas.width, (y + .5) * pixelHeight, width, height, radius, exponent);
      const alpha = Math.round(255 * glassRimLight(point, pixelHeight));
      bitmap.data[(y * canvas.width + x) * 4 + 3] = alpha;
      bitmap.data[((canvas.height - y - 1) * canvas.width + x) * 4 + 3] = alpha;
    }
  }
  context.putImageData(bitmap, 0, 0);
  return canvas.toDataURL();
}

function field(key: string, width: number, height: number, radius: number, exponent: number, pixelRatio: number) {
  const previous = fields.get(key);
  if (previous) return previous;
  // A small smooth field is sufficient; never allocate a screen-resolution texture.
  const scale = Math.min(.75, 520 / Math.max(width, height));
  const w = Math.max(2, Math.round(width * scale)), h = Math.max(2, Math.round(height * scale));
  const bevel = Math.min(36, Math.min(width, height) * .3);
  const xs = new Float32Array(w * h), ys = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const point = glassContour((x + .5) * width / w, (y + .5) * height / h, width, height, radius, exponent);
    const sample = liquidGlassSample(point, bevel);
    const index = y * w + x;
    xs[index] = sample.x;
    ys[index] = sample.y;
  }
  const displacementScale = normalizeLiquidGlassField(xs, ys);
  const result = { scale: displacementScale, map: packedFieldPng(w, h, xs, ys),
    rim: rimMask(width, height, radius, exponent, pixelRatio) };
  if (fields.size >= 4) fields.delete(fields.keys().next().value as string);
  fields.set(key, result);
  return result;
}

/** The SVG samples the live browser backdrop; no page screenshot or DOM copy is taken. */
export function createLiquidSurface(pane: HTMLElement, rim: HTMLElement) {
  const ns = 'http://www.w3.org/2000/svg';
  const primitive = <Tag extends keyof SVGElementTagNameMap>(name: Tag, attributes: Record<string, string>) => {
    const element = document.createElementNS(ns, name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    return element;
  };
  const defs = document.createElementNS(ns, 'svg');
  defs.classList.add('ta-glass-defs');
  defs.setAttribute('aria-hidden', 'true');
  defs.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;pointer-events:none';
  const filter = primitive('filter', { filterUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB', x: '0', y: '0' });
  filter.id = `ta-glass-lens-${++sequence}`;
  const texture = primitive('feImage', { result: 'packed', preserveAspectRatio: 'none' });
  filter.append(texture, primitive('feColorMatrix', { in: 'packed', type: 'matrix', values: UNPACK, result: 'vectors' }));
  const channels = [
    { name: 'red', strength: 1.065, matrix: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0' },
    { name: 'green', strength: 1, matrix: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0' },
    { name: 'blue', strength: .935, matrix: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0' },
  ];
  const rays = channels.map(({ name, matrix, strength }) => {
    const ray = primitive('feDisplacementMap', { in: 'SourceGraphic', in2: 'vectors', xChannelSelector: 'R', yChannelSelector: 'G', result: `${name}-ray`, scale: '0' });
    filter.append(ray, primitive('feColorMatrix', { in: `${name}-ray`, type: 'matrix', values: `${matrix}  0 0 0 ${1 / 3} 0`, result: name }));
    return { ray, strength };
  });
  // One displacement field serves all three rays. Recombine their premultiplied colors.
  filter.append(
    primitive('feComposite', { in: 'red', in2: 'green', operator: 'arithmetic', k2: '1', k3: '1', result: 'red-green' }),
    primitive('feComposite', { in: 'red-green', in2: 'blue', operator: 'arithmetic', k2: '1', k3: '1', result: 'split' }),
    primitive('feColorMatrix', { in: 'split', type: 'matrix', values: '3 0 0 0 0  0 3 0 0 0  0 0 3 0 0  0 0 0 1 0' }),
  );
  defs.append(filter);
  // Chromium resolves local CSS filter URLs in the element's own tree scope.
  pane.append(defs);
  let disposed = false, version = 0, key = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  const syncBounds = () => {
    const { width, height } = pane.getBoundingClientRect();
    if (width < 2 || height < 2) return;
    filter.setAttribute('width', String(width)); filter.setAttribute('height', String(height));
    texture.setAttribute('width', String(width)); texture.setAttribute('height', String(height));
    return { width: Math.round(width), height: Math.round(height) };
  };
  const update = () => {
    if (disposed) return;
    const bounds = syncBounds();
    if (!bounds) return;
    const css = getComputedStyle(pane);
    const radius = Math.min(parseFloat(css.borderTopLeftRadius) || 38, bounds.width / 2, bounds.height / 2);
    const exponent = glassCornerExponent(css.getPropertyValue('corner-top-left-shape'));
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const nextKey = `${bounds.width}:${bounds.height}:${radius}:${exponent}:${pixelRatio}`;
    if (key === nextKey) return;
    key = nextKey;
    const current = ++version;
    const data = field(key, bounds.width, bounds.height, radius, exponent, pixelRatio);
    if (data.rim) rim.style.setProperty('--ta-glass-rim-mask', `url("${data.rim}")`);
    const image = new Image();
    image.src = data.map;
    void image.decode().then(() => {
      if (disposed || current !== version) return;
      texture.setAttribute('href', data.map);
      for (const { ray, strength } of rays) ray.setAttribute('scale', String(data.scale * strength));
      pane.style.setProperty('--ta-glass-refraction', `url(#${filter.id})`);
    }).catch(() => { /* A browser that cannot decode the field keeps the uniform glass surface. */ });
  };
  const observer = new ResizeObserver(() => {
    syncBounds();
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(update, 90);
  });
  observer.observe(pane);
  update();
  return {
    update,
    destroy() {
      disposed = true; version++;
      observer.disconnect(); if (timer !== undefined) clearTimeout(timer);
      defs.remove(); pane.style.removeProperty('--ta-glass-refraction');
      rim.style.removeProperty('--ta-glass-rim-mask');
    },
  };
}
