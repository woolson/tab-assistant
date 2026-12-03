import { createLiquidSurface, supportsRefraction } from './liquidSurface';
import { quickSearchAppearance, quickSearchGlassVariables, type QuickSearchAppearance } from '../quickSearchAppearance';

export interface SearchGlassController {
  update: (appearance: QuickSearchAppearance) => void;
  destroy: () => void;
}

const styledRoots = new WeakSet<Node>();
const styles = `
.ta-glass-scene { position: absolute; inset: 0; border-radius: inherit; pointer-events: none; --qs-glass-rgb: 246,249,255; }
.ta-glass-scene[data-theme='dark'] { --qs-glass-rgb: 20,26,39; }
.ta-glass-layer { position: absolute; inset: 0; border-radius: inherit; pointer-events: none; }
.ta-glass-optics { z-index: 0; }
.ta-glass-scene[data-material='classic'] .ta-glass-optics { background: rgb(var(--qs-glass-rgb)); }
/* 毛玻璃由场景层统一裁切，避免模糊层重复裁切圆角产生浅色边缘。 */
.ta-glass-scene[data-material='frosted'] { overflow: hidden; }
.ta-glass-scene[data-material='frosted'] .ta-glass-optics { border-radius: 0; background: rgba(var(--qs-glass-rgb),var(--qs-glass-opacity)); backdrop-filter: blur(var(--qs-glass-blur)) saturate(1.5); -webkit-backdrop-filter: blur(var(--qs-glass-blur)) saturate(1.5); }
.ta-glass-scene[data-material='liquid'] {
  --qs-glass-rgb: 250,250,252;
  --ta-glass-finish: brightness(1.02) saturate(1.85);
  --ta-glass-edge: rgba(19,19,24,.17);
  --ta-glass-shade: rgba(19,19,24,.08);
  --ta-glass-glint: .63;
}
.ta-glass-scene[data-material='liquid'][data-theme='dark'] {
  --qs-glass-rgb: 24,24,27;
  --ta-glass-finish: brightness(.91) saturate(1.65);
  --ta-glass-edge: rgba(0,0,0,.34);
  --ta-glass-shade: rgba(0,0,0,.16);
  --ta-glass-glint: .36;
}
.ta-glass-scene[data-material='liquid'][data-surface='button'] {
  --qs-glass-rgb: 194,194,201;
  --ta-glass-fill-opacity: calc(var(--qs-glass-opacity) * .6);
}
.ta-glass-scene[data-material='liquid'][data-surface='button'][data-theme='dark'] {
  --qs-glass-rgb: 82,82,90;
}
.ta-glass-scene[data-material='liquid'] .ta-glass-optics {
  background-color: rgba(var(--qs-glass-rgb),var(--ta-glass-fill-opacity,var(--qs-glass-opacity)));
  backdrop-filter: blur(var(--qs-glass-blur)) var(--ta-glass-refraction,) var(--ta-glass-finish);
}
.ta-glass-rim { display: none; z-index: 1; }
.ta-glass-scene[data-surface='panel'] .ta-glass-rim {
  box-shadow: 0 0 0 .5px var(--ta-glass-edge), 1.5px 0 0 -.5px var(--ta-glass-shade), -1.5px 0 0 -.5px var(--ta-glass-shade),
    inset 0 1px 1px rgba(255,255,255,.12), inset 0 -1px 1px rgba(255,255,255,.1);
}
.ta-glass-rim::before { content: ''; position: absolute; inset: 0; border-radius: inherit; corner-shape: inherit;
  background-color: rgba(255,255,255,var(--ta-glass-glint));
  mask-image: var(--ta-glass-rim-mask, linear-gradient(transparent,transparent)); mask-size: 100% 100%; }
.ta-glass-scene[data-material='liquid'] .ta-glass-rim { display: block; }
@supports (corner-shape: squircle) {
  .ta-glass-scene, .ta-glass-layer { corner-shape: inherit; }
}
@media (prefers-contrast: more), (prefers-reduced-transparency: reduce) {
  .ta-glass-scene[data-material='liquid'] .ta-glass-optics { background-color: rgb(var(--qs-glass-rgb)); backdrop-filter: none; }
}
`;

function ensureStyles(root: Node) {
  if (styledRoots.has(root)) return;
  const node = document.createElement('style');
  node.textContent = styles;
  if (root.nodeType === Node.DOCUMENT_NODE) (root as Document).head.append(node);
  else root.appendChild(node);
  styledRoots.add(root);
}

/** A separate optical plane keeps React content out of backdrop-filter roots. */
export function createSearchGlass(container: HTMLElement, initial: QuickSearchAppearance, surface: 'panel' | 'button' = 'panel'): SearchGlassController {
  ensureStyles(container.getRootNode());
  const scene = document.createElement('div');
  scene.className = 'ta-glass-scene';
  scene.dataset.surface = surface;
  scene.setAttribute('aria-hidden', 'true');
  const optics = document.createElement('div');
  optics.className = 'ta-glass-optics ta-glass-layer';
  const rim = document.createElement('div');
  rim.className = 'ta-glass-rim ta-glass-layer';
  scene.append(optics, rim);
  container.prepend(scene);
  let engine: ReturnType<typeof createLiquidSurface> | undefined;
  let disposed = false;

  const removeEngine = () => {
    engine?.destroy();
    engine = undefined;
  };
  const update = (value: QuickSearchAppearance) => {
    if (disposed) return;
    const appearance = quickSearchAppearance(value);
    const dark = appearance.theme === 'dark' || appearance.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const theme = dark ? 'dark' : 'light';
    const material = appearance.quickSearchMaterial;
    scene.dataset.material = material;
    scene.dataset.theme = theme;
    Object.entries(quickSearchGlassVariables({ ...appearance, theme })).forEach(([name, value]) => scene.style.setProperty(name, value));
    if (material === 'liquid' && supportsRefraction) {
      if (!engine) {
        engine = createLiquidSurface(optics, rim);
      }
      engine.update();
    } else removeEngine();
  };
  update(initial);
  return {
    update,
    destroy() {
      if (disposed) return;
      disposed = true; removeEngine(); scene.remove();
    },
  };
}
