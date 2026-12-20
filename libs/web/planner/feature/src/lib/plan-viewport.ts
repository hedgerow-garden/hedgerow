import { computed, signal } from '@angular/core';
import {
  fitView,
  formatPlanFrame,
  frameAround,
  MAX_PLAN_SCALE,
  MIN_PLAN_SCALE,
  visibleArea,
  zoomAbout,
  type PlanFrame,
  type PlanRect,
  type PlanView,
} from '@hedgerow/garden-layout';

/** What the plan's view reads from the canvas around it. */
export interface PlanViewportHost {
  /** The viewport's size, in screen pixels; zero before it is laid out. */
  size(): { width: number; height: number };
  /** The plot the plan draws, in plan inches. */
  plot(): PlanFrame;
  /** The beds and areas, in plan inches. */
  content(): PlanRect[];
  /** Where to remember the view in this browser, or null to always open fitted. */
  key(): string | null;
}

/**
 * How the plan is zoomed and panned on screen. It opens on the view
 * remembered for the property, or fitted to the beds, and follows the plot
 * until the member zooms, pans, or fits.
 */
export class PlanViewport {
  private readonly scale = signal(1);
  private readonly panX = signal(0);
  private readonly panY = signal(0);
  /** Set once the member zooms, pans, or fits; until then the view follows the plot. */
  private touched = false;

  /** The CSS transform that draws the view. */
  readonly transform = computed(
    () => `translate(${this.panX()}px, ${this.panY()}px) scale(${this.scale()})`,
  );

  constructor(private readonly host: PlanViewportHost) {}

  /** The current zoom, which a pinch starts from. */
  currentScale(): number {
    return this.scale();
  }

  /** Zooms by `factor` about the middle of the viewport. */
  zoomBy(factor: number) {
    this.touched = true;
    const { width, height } = this.host.size();
    this.setView(zoomAbout(this.view(), factor, { x: width / 2, y: height / 2 }));
  }

  /** Shows every bed and walkway, as large as fits. */
  fit() {
    this.touched = true;
    this.setView(this.fittedView());
  }

  /** Moves the plan by a screen distance, as a pan drag does. */
  panBy(dx: number, dy: number) {
    this.panX.update((x) => x + dx);
    this.panY.update((y) => y + dy);
  }

  /** Zooms a pinch's starting scale by how far the fingers spread. */
  pinchTo(startScale: number, ratio: number) {
    this.scale.set(Math.min(MAX_PLAN_SCALE, Math.max(MIN_PLAN_SCALE, startScale * ratio)));
  }

  /** A pan or pinch has ended: the view is now the member's, so keep it. */
  settle() {
    this.touched = true;
    this.remember();
  }

  /**
   * The viewport resized or the plot changed. Until the member has touched the
   * view it opens again. After that, a new plot keeps the same part of the
   * plan in view rather than the same pixels.
   *
   * @param before - The plot the view was showing, or null on the first draw.
   */
  follow(before: PlanFrame | null) {
    if (!this.touched) {
      this.open();
      return;
    }
    const plot = this.host.plot();
    if (!before || formatPlanFrame(before) === formatPlanFrame(plot)) return;
    const size = this.host.size();
    this.apply(fitView(size, plot, visibleArea(size, before, this.view())));
  }

  /** Opens on the view remembered for this plan, or fitted to the beds. */
  private open() {
    const remembered = this.remembered();
    const rects = this.host.content();
    const shows = (a: PlanFrame) =>
      rects.some((r) => r.x1 > a.x && r.x0 < a.x + a.w && r.y1 > a.y && r.y0 < a.y + a.h);
    if (remembered && (rects.length === 0 || shows(remembered))) {
      this.apply(fitView(this.host.size(), this.host.plot(), remembered));
    } else {
      this.apply(this.fittedView());
    }
  }

  private fittedView(): PlanView {
    const rects = this.host.content();
    const plot = this.host.plot();
    return fitView(this.host.size(), plot, rects.length ? frameAround(rects) : plot);
  }

  private view(): PlanView {
    return { scale: this.scale(), panX: this.panX(), panY: this.panY() };
  }

  private setView(view: PlanView) {
    this.apply(view);
    this.remember();
  }

  private apply(view: PlanView) {
    this.scale.set(view.scale);
    this.panX.set(view.panX);
    this.panY.set(view.panY);
  }

  /** The visible part of the plan, kept per property in this browser only. */
  private remember() {
    const key = this.host.key();
    const size = this.host.size();
    if (!key || size.width <= 0 || size.height <= 0) return;
    try {
      localStorage.setItem(key, JSON.stringify(visibleArea(size, this.host.plot(), this.view())));
    } catch {
      /* storage blocked or full: the plan still works, it just opens fitted next time */
    }
  }

  private remembered(): PlanFrame | null {
    const key = this.host.key();
    if (!key) return null;
    try {
      const area = JSON.parse(localStorage.getItem(key) ?? 'null') as PlanFrame | null;
      const valid =
        area && [area.x, area.y, area.w, area.h].every(Number.isFinite) && area.w > 0 && area.h > 0;
      return valid ? area : null;
    } catch {
      return null;
    }
  }
}
