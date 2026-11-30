import assert from 'node:assert/strict';
import test from 'node:test';
import { FrameResizeObserver } from './frameResizeObserver.ts';

function fixture() {
  const targets = new Map<Element, ResizeObserverOptions | undefined>();
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 0;
  let nativeCallback: ResizeObserverCallback;
  let nativeObserver: ResizeObserver;

  class FakeResizeObserver implements ResizeObserver {
    constructor(callback: ResizeObserverCallback) {
      nativeCallback = callback;
      nativeObserver = this;
    }
    observe(target: Element, options?: ResizeObserverOptions) { targets.set(target, options); }
    unobserve(target: Element) { targets.delete(target); }
    disconnect() { targets.clear(); }
  }

  const browserWindow = {
    ResizeObserver: FakeResizeObserver,
    requestAnimationFrame(callback: FrameRequestCallback) {
      const id = nextFrame++;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame(id: number) { frames.delete(id); },
  } as unknown as typeof window;

  return {
    browserWindow, targets, frames,
    deliver(...entries: ResizeObserverEntry[]) { nativeCallback(entries, nativeObserver); },
    runFrame() {
      const callbacks = Array.from(frames.values());
      frames.clear();
      callbacks.forEach(callback => callback(0));
    },
  };
}

const entry = (target: Element, width: number) => ({ target, contentRect: { width } }) as ResizeObserverEntry;

test('resize updates wait for the next frame and use the latest entry per target', () => {
  const f = fixture();
  const first = {} as Element;
  const second = {} as Element;
  const deliveries: ResizeObserverEntry[][] = [];
  const observer = new FrameResizeObserver((entries, receiver) => {
    assert.equal(receiver, observer);
    deliveries.push(entries);
  }, f.browserWindow);
  observer.observe(first, { box: 'border-box' });
  observer.observe(second);
  assert.deepEqual(f.targets.get(first), { box: 'border-box' });

  f.deliver(entry(first, 40), entry(second, 80));
  f.deliver(entry(first, 50));
  assert.equal(deliveries.length, 0);
  assert.equal(f.frames.size, 1);

  f.runFrame();
  assert.deepEqual(deliveries, [[entry(first, 50), entry(second, 80)]]);
  assert.equal(f.frames.size, 0);
});

test('unobserving or disconnecting drops queued resize updates', () => {
  const f = fixture();
  const first = {} as Element;
  const second = {} as Element;
  const deliveries: ResizeObserverEntry[][] = [];
  const observer = new FrameResizeObserver(entries => { deliveries.push(entries); }, f.browserWindow);
  observer.observe(first);
  observer.observe(second);
  f.deliver(entry(first, 60), entry(second, 70));
  observer.unobserve(first);
  f.runFrame();
  assert.deepEqual(deliveries, [[entry(second, 70)]]);

  f.deliver(entry(second, 80));
  observer.disconnect();
  assert.equal(f.frames.size, 0);
  assert.equal(f.targets.size, 0);
  f.runFrame();
  assert.equal(deliveries.length, 1);
});
