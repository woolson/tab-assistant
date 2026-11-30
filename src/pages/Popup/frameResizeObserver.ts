import ResizeObserverPolyfill from 'resize-observer-polyfill';

/** Deliver resize notifications before the next layout pass, including Ant Design's follow-up writes. */
export class FrameResizeObserver implements ResizeObserver {
  private readonly observer: ResizeObserver;
  private readonly window: typeof window;
  private readonly pendingEntries = new Map<Element, ResizeObserverEntry>();
  private frame: number | undefined;

  constructor(callback: ResizeObserverCallback, browserWindow = window) {
    this.window = browserWindow;
    const Observer = browserWindow.ResizeObserver ?? ResizeObserverPolyfill;
    this.observer = new Observer(entries => {
      for (const entry of entries) this.pendingEntries.set(entry.target, entry);
      if (this.frame !== undefined) return;

      this.frame = this.window.requestAnimationFrame(() => {
        this.frame = undefined;
        const pending = Array.from(this.pendingEntries.values());
        this.pendingEntries.clear();
        if (pending.length) callback(pending, this);
      });
    });
  }

  observe(target: Element, options?: ResizeObserverOptions) {
    this.observer.observe(target, options);
  }

  unobserve(target: Element) {
    this.observer.unobserve(target);
    this.pendingEntries.delete(target);
    if (!this.pendingEntries.size) this.cancelFrame();
  }

  disconnect() {
    this.observer.disconnect();
    this.pendingEntries.clear();
    this.cancelFrame();
  }

  private cancelFrame() {
    if (this.frame === undefined) return;
    this.window.cancelAnimationFrame(this.frame);
    this.frame = undefined;
  }
}

const surface = typeof document === 'undefined' ? undefined : document.documentElement.dataset.surface;
export default surface === 'popup' || surface === 'sidepanel' ? FrameResizeObserver : ResizeObserverPolyfill;
