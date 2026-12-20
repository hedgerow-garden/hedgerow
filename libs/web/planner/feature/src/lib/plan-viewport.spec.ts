import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fitView, frameAround, type PlanFrame, type PlanRect } from '@hedgerow/garden-layout';
import { PlanViewport } from './plan-viewport';

const SIZE = { width: 800, height: 600 };
const BED: PlanRect = { x0: 0, y0: 0, x1: 96, y1: 48 };

function transformOf(view: { scale: number; panX: number; panY: number }) {
  return `translate(${view.panX}px, ${view.panY}px) scale(${view.scale})`;
}

/** A plain map standing in for the browser's localStorage. */
function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    items,
  };
}

function viewport(options: { plot?: PlanFrame; content?: PlanRect[]; key?: string | null } = {}) {
  const host = {
    plot: options.plot ?? { x: -36, y: -36, w: 400, h: 300 },
    content: options.content ?? [BED],
    key: options.key === undefined ? 'plan-view:g1' : options.key,
  };
  const view = new PlanViewport({
    size: () => SIZE,
    plot: () => host.plot,
    content: () => host.content,
    key: () => host.key,
  });
  return { view, host };
}

describe('PlanViewport', () => {
  let storage: ReturnType<typeof memoryStorage>;
  beforeEach(() => {
    storage = memoryStorage();
    vi.stubGlobal('localStorage', storage);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('opens fitted to the beds when no view is remembered', () => {
    const { view, host } = viewport();
    view.follow(null);
    expect(view.transform()).toBe(transformOf(fitView(SIZE, host.plot, frameAround([BED]))));
  });

  it('opens on the view remembered for the property', () => {
    const remembered = { x: 0, y: 0, w: 50, h: 40 };
    storage.setItem('plan-view:g1', JSON.stringify(remembered));
    const { view, host } = viewport();
    view.follow(null);
    expect(view.transform()).toBe(transformOf(fitView(SIZE, host.plot, remembered)));
  });

  it('ignores a remembered view that shows none of the beds, or is not a view', () => {
    const fitted = transformOf(fitView(SIZE, viewport().host.plot, frameAround([BED])));
    storage.setItem('plan-view:g1', JSON.stringify({ x: 300, y: 200, w: 20, h: 20 }));
    const offPlan = viewport().view;
    offPlan.follow(null);
    expect(offPlan.transform()).toBe(fitted);
    storage.setItem('plan-view:g1', '{"x":"left"}');
    const garbled = viewport().view;
    garbled.follow(null);
    expect(garbled.transform()).toBe(fitted);
  });

  it('remembers the view after a zoom, and only when it has somewhere to keep it', () => {
    const { view } = viewport();
    view.follow(null);
    view.zoomBy(2);
    const kept = JSON.parse(storage.getItem('plan-view:g1') ?? 'null') as PlanFrame;
    expect(kept.w).toBeGreaterThan(0);
    const keyless = viewport({ key: null }).view;
    storage.items.clear();
    keyless.zoomBy(2);
    expect(storage.items.size).toBe(0);
  });

  it('keeps working when the browser refuses storage', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    const { view } = viewport();
    expect(() => {
      view.follow(null);
      view.fit();
    }).not.toThrow();
  });

  it('follows the plot until touched, then keeps the same part of the plan in view', () => {
    const { view, host } = viewport();
    view.follow(null);
    view.panBy(40, 0);
    view.settle();
    const before = host.plot;
    const panned = view.transform();
    view.follow(before);
    expect(view.transform()).toBe(panned);
    host.plot = { x: -36, y: -36, w: 800, h: 600 };
    view.follow(before);
    expect(view.transform()).not.toBe(panned);
  });

  it('keeps a pinch within the zoom limits', () => {
    const { view } = viewport();
    view.pinchTo(1, 100);
    expect(view.currentScale()).toBe(16);
    view.pinchTo(1, 0.01);
    expect(view.currentScale()).toBe(0.5);
  });
});
