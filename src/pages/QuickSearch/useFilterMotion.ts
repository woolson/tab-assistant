import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';
import type { QuickSearchFilter } from '../../common/quickSearch';

type Direction = 1 | -1;
type Bounds = { left: number; top: number; width: number; height: number };
type PendingSlide = { outgoing: HTMLDivElement; direction: Direction; transform: string; opacity: string };

const FILTER_ENTER_DISTANCE_PX = 18;
const FILTER_ENTER_DURATION_MS = 300;
const FILTER_EXIT_DURATION_MS = 180;

export function useFilterMotion(filter: QuickSearchFilter, viewport: RefObject<HTMLDivElement>) {
  const filters = useRef<HTMLDivElement>(null);
  const highlight = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const bounds = useRef<Bounds>();
  const pending = useRef<PendingSlide>();
  const outgoing = useRef<HTMLDivElement>();
  const animations = useRef<Animation[]>([]);
  const version = useRef(0);

  const clearSlide = useCallback(() => {
    version.current++;
    animations.current.forEach(animation => animation.cancel());
    animations.current = [];
    pending.current?.outgoing.remove();
    pending.current = undefined;
    outgoing.current?.remove();
    outgoing.current = undefined;
    stage.current?.removeAttribute('data-sliding');
  }, []);

  const prepareSlide = useCallback((direction: Direction) => {
    const current = viewport.current, container = stage.current;
    const computed = current ? getComputedStyle(current) : undefined;
    const transform = computed ? computed.transform : 'none';
    const opacity = computed ? computed.opacity : '1';
    clearSlide();
    if (!current || !container || !current.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    // A visual snapshot lets the live list update immediately, including keyboard/ARIA state.
    const clone = current.cloneNode(true) as HTMLDivElement;
    clone.removeAttribute('id');
    clone.removeAttribute('role');
    clone.setAttribute('aria-hidden', 'true');
    clone.setAttribute('inert', '');
    clone.classList.add('quick-search-results-outgoing');
    clone.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
    const currentSelection = current.querySelector<HTMLElement>('.quick-search-selection');
    const oldSelection = clone.querySelector<HTMLElement>('.quick-search-selection');
    if (currentSelection && oldSelection) {
      const style = getComputedStyle(currentSelection);
      oldSelection.dataset.animate = 'false';
      oldSelection.style.transform = style.transform;
      oldSelection.style.height = style.height;
      // The outgoing copy keeps the glass rim and tint. Its SVG filter belongs to the live slider.
      oldSelection.querySelector('.ta-glass-defs')?.remove();
      oldSelection.querySelector<HTMLElement>('.ta-glass-optics')?.style.removeProperty('--ta-glass-refraction');
    }
    clone.style.transform = transform;
    clone.style.opacity = opacity;
    container.append(clone);
    clone.scrollTop = current.scrollTop;
    pending.current = { outgoing: clone, direction, transform, opacity };
  }, [clearSlide, viewport]);

  useLayoutEffect(() => {
    const container = filters.current, pill = highlight.current;
    if (!container || !pill) return;
    const align = (animate: boolean) => {
      const button = container.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
      if (!button) return;
      const next = { left: button.offsetLeft, top: button.offsetTop, width: button.offsetWidth, height: button.offsetHeight };
      if (!next.width || !next.height) return;
      const previous = bounds.current;
      if (previous && Object.keys(next).every(key => previous[key as keyof Bounds] === next[key as keyof Bounds])) return;
      pill.dataset.animate = String(animate && !!previous);
      pill.style.transform = `translate3d(${next.left}px, ${next.top}px, 0)`;
      pill.style.width = `${next.width}px`;
      pill.style.height = `${next.height}px`;
      pill.hidden = false;
      bounds.current = next;
    };
    align(true);
    const observer = new ResizeObserver(() => align(false));
    observer.observe(container, { box: 'border-box' });
    container.querySelectorAll('button').forEach(button => observer.observe(button, { box: 'border-box' }));
    return () => observer.disconnect();
  }, [filter]);

  // Run after the live list's selection/scroll alignment has committed.
  useLayoutEffect(() => {
    const slide = pending.current, current = viewport.current;
    if (!slide || !current) return;
    pending.current = undefined;
    outgoing.current = slide.outgoing;
    stage.current?.setAttribute('data-sliding', 'true');
    const token = ++version.current;
    const enterOffsetPx = slide.direction * FILTER_ENTER_DISTANCE_PX;
    animations.current = [
      slide.outgoing.animate(
        [
          { opacity: slide.opacity, transform: slide.transform },
          { opacity: '0', transform: slide.transform },
        ],
        { duration: FILTER_EXIT_DURATION_MS, easing: 'ease', fill: 'both' },
      ),
      current.animate(
        [{ opacity: '0' }, { opacity: '1' }],
        { duration: FILTER_ENTER_DURATION_MS, easing: 'ease', fill: 'both' },
      ),
      current.animate(
        [
          { transform: `translate3d(${enterOffsetPx}px, 0, 0)` },
          { transform: 'translate3d(0, 0, 0)' },
        ],
        { duration: FILTER_ENTER_DURATION_MS, easing: 'cubic-bezier(.25, .8, .25, 1)', fill: 'both' },
      ),
    ];
    void Promise.all(animations.current.map(animation => animation.finished)).then(() => {
      if (version.current === token) clearSlide();
    }).catch(() => {}); // Superseded slides are cancelled when a key repeats.
  }, [filter, clearSlide, viewport]);

  useLayoutEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const changed = () => { if (media.matches) clearSlide(); };
    media.addEventListener('change', changed);
    return () => { media.removeEventListener('change', changed); clearSlide(); };
  }, [clearSlide]);

  return { filters, highlight, stage, prepareSlide };
}
