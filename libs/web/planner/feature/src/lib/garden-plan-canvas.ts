import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  DestroyRef,
  afterNextRender,
  afterRenderEffect,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { plantingName } from '@hedgerow/shared-types';
import { AuthApiService } from '@hedgerow/web-shared-data-access';
import {
  plantingMarkLabel,
  catalogDropOutcome,
  formatPlanFrame,
  frameAround,
  rectsFit,
  rectAtPlotEdge,
  type PlanFrame,
  pairRequiredSpacing,
} from '@hedgerow/garden-layout';
import { formatPlanSize } from '@hedgerow/units';
import { hitTestPlan, isClickNotDrag } from '@hedgerow/garden-layout/hit-test';
import { plantingFootprintRadius } from '@hedgerow/garden-layout/footprint';
import { drawableBeds } from '@hedgerow/garden-layout/drawable-beds';
import { overviewPlantingLabels } from '@hedgerow/garden-layout/overview-labels';
import { bedPlanSize, localToPlan } from '@hedgerow/garden-layout/rotate';
import type { DropTarget } from '@hedgerow/garden-layout/drop';
import {
  areaOutlines,
  bedAt,
  bedGridLines,
  contentRects,
  dropTargetAt,
  marginBands,
  soilSize,
  type PlanBox,
} from '@hedgerow/garden-layout/plan-drawing';
import { dragPreview, startDrag, type PlanDrag } from '@hedgerow/garden-layout/plan-gestures';
import type {
  BedGeometryDto,
  LayoutWalkwayDto,
  LayoutBedDto,
  LayoutPlantingDto,
  PriorCropDto,
  PropertyAreaDto,
} from '@hedgerow/shared-types';
import { PlanViewport } from './plan-viewport';

const HANDLE_INCHES = 8;
const NO_PLANTINGS: LayoutPlantingDto[] = [];
const NO_NAMES: Array<{ name: string; count: number }> = [];

/** A drag on the plan, or two fingers pinching it. */
type Gesture = PlanDrag | { type: 'pinch'; startDist: number; startScale: number };

/**
 * The garden plan drawn to scale: beds, walkways, and plantings, which the
 * member pans, zooms, and drags. Which drag a press starts, and where a dragged
 * bed or walkway lands, are layout rules (`plan-gestures`); the zoom and pan live
 * in {@link PlanViewport}. This component draws and wires pointer events to them.
 */
@Component({
  standalone: true,
  selector: 'og-garden-plan-canvas',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './garden-plan-canvas.html',
})
export class GardenPlanCanvas {
  readonly handleInches = HANDLE_INCHES;
  readonly planSize = bedPlanSize;
  readonly formatPlanSize = formatPlanSize;
  readonly units = inject(AuthApiService).units;

  priorNames(bedId: string): string[] {
    return this.priorCrops()
      .filter((crop) => crop.bedId === bedId)
      .map((crop) => crop.commonName);
  }
  readonly beds = input<LayoutBedDto[]>([]);
  readonly walkways = input<LayoutWalkwayDto[]>([]);
  /** The property's typed areas, outlined around their beds when there are two or more. */
  readonly plantingAreas = input<PropertyAreaDto[]>([]);
  readonly outlines = computed(() => areaOutlines(this.beds(), this.plantingAreas()));
  readonly plantings = input<LayoutPlantingDto[]>([]);
  readonly priorCrops = input<PriorCropDto[]>([]);
  readonly selectedId = input<string | null>(null);
  readonly canEdit = input(false);
  readonly online = input(true);
  readonly allowBedGeometry = input(true);
  readonly allowPlantingDrag = input(true);
  readonly showPlantingMarks = input(true);
  readonly showBedCaption = input(true);
  /** Spacing of the plant being placed. Draws the room that spacing still has. */
  readonly probeSpacing = input<number | null>(null);
  readonly planLabel = input('Garden plan');
  /** Garden length and width. When both are set, the plot is that rectangle. */
  readonly plotLengthInches = input<number | null>(null);
  readonly plotWidthInches = input<number | null>(null);
  /**
   * Where to remember this plan's zoom and position in this browser, or null
   * to always open fitted to the beds.
   */
  readonly viewKey = input<string | null>(null);

  readonly focusBed = output<string>();
  readonly plantingDrop = output<{
    plantingId: string;
    before: LayoutPlantingDto;
    target: DropTarget;
  }>();
  readonly bedGeometry = output<{ bedId: string; geometry: BedGeometryDto }>();
  readonly walkwayGeometry = output<{ walkway: LayoutWalkwayDto }>();
  readonly gestureEnd = output();
  readonly missedBed = output();
  readonly offlineRequired = output();
  readonly planActivate = output();
  readonly planPointer = output<{ clientX: number; clientY: number }>();
  readonly selectPlanting = output<string | null>();

  private readonly svgRef = viewChild<ElementRef<SVGSVGElement>>('planSvg');

  private readonly viewport = new PlanViewport({
    size: () => this.viewportSize(),
    plot: () => this.plot(),
    content: () => contentRects(this.beds(), this.walkways()),
    key: () => this.viewKey(),
  });
  readonly cssTransform = this.viewport.transform;

  constructor() {
    // The plan can draw before the property's size arrives (cached layout
    // first), so the view follows the plot until the member touches it.
    let shownPlot: PlanFrame | null = null;
    afterRenderEffect(() => {
      const plot = this.plot();
      untracked(() => {
        const before = shownPlot;
        shownPlot = plot;
        this.viewport.follow(before);
      });
    });
    // The page around the plan can still settle after it first draws (the
    // side panel fills in), and windows get resized: keep the view until touched.
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const host = this.viewportHost();
      if (!host || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => this.viewport.follow(null));
      observer.observe(host);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  private readonly previewPlant = signal<{ id: string; x: number; y: number } | null>(null);
  readonly probePoint = signal<{ x: number; y: number } | null>(null);
  private readonly previewInvalid = signal(false);
  private readonly previewBed = signal<{ id: string; geometry: BedGeometryDto } | null>(null);
  private readonly previewWalkway = signal<LayoutWalkwayDto | null>(null);
  private gesture: Gesture | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  private pointerStart = { x: 0, y: 0 };

  readonly drawnBeds = computed(() => {
    const preview = this.previewBed();
    return drawableBeds(this.beds()).map((bed) =>
      preview && bed.id === preview.id ? { ...bed, geometry: preview.geometry } : bed,
    );
  });

  readonly drawnWalkways = computed(() => {
    const preview = this.previewWalkway();
    return this.walkways().map((walkway) =>
      preview && walkway.id === preview.id ? preview : walkway,
    );
  });

  private readonly plantingsByBed = computed(() => {
    const map = new Map<string, LayoutPlantingDto[]>();
    for (const planting of this.plantings()) {
      const bedId = planting.placement?.bedId;
      if (!bedId) continue;
      const list = map.get(bedId);
      if (list) list.push(planting);
      else map.set(bedId, [planting]);
    }
    return map;
  });

  private readonly overviewNamesByBed = computed(() => {
    const map = new Map<string, Array<{ name: string; count: number }>>();
    for (const label of overviewPlantingLabels(this.plantings())) {
      map.set(label.bedId, label.names);
    }
    return map;
  });

  readonly soilSize = soilSize;
  readonly gridLines = bedGridLines;

  /** Ids and sizes only, so a move does not refit the camera under the pointer. */
  private readonly structureKey = computed(() => {
    const beds = drawableBeds(this.beds())
      .map((bed) => {
        const geo = bed.geometry;
        return `${bed.id}:${geo.lengthInches}:${geo.widthInches}:${geo.orientation}`;
      })
      .join(',');
    const walkways = this.walkways()
      .map((walkway) => `${walkway.id}:${walkway.lengthInches}:${walkway.widthInches}`)
      .join(',');
    return `${beds}|${walkways}`;
  });

  private readonly camera = linkedSignal<string, PlanFrame>({
    source: () => this.structureKey(),
    computation: (_source, previous) => {
      const rects = untracked(() => contentRects(this.beds(), this.walkways()));
      const next = frameAround(rects);
      if (previous && rectsFit(previous.value, rects)) return previous.value;
      return next;
    },
  });

  readonly plot = computed(() => {
    const length = this.plotLengthInches();
    const width = this.plotWidthInches();
    if (length != null && width != null) return { x: 0, y: 0, w: length, h: width };
    return this.camera();
  });

  readonly viewBox = computed(() => formatPlanFrame(this.plot()));

  readonly atPlotEdge = computed(() => {
    if (!this.allowBedGeometry()) return false;
    const frame = this.plot();
    const beds = this.drawnBeds().map((bed) => ({
      x: bed.geometry.originXInches,
      y: bed.geometry.originYInches,
      ...bedPlanSize(bed.geometry),
    }));
    const walkways = this.drawnWalkways().map((walkway) => ({
      x: walkway.originXInches,
      y: walkway.originYInches,
      width: walkway.lengthInches,
      height: walkway.widthInches,
    }));
    return [...beds, ...walkways].some((r) => rectAtPlotEdge(frame, r.x, r.y, r.width, r.height));
  });

  zoomIn() {
    this.viewport.zoomBy(1.25);
  }

  zoomOut() {
    this.viewport.zoomBy(0.8);
  }

  /** Shows every bed and walkway, as large as fits. */
  fit() {
    this.viewport.fit();
  }

  private viewportHost(): HTMLElement | null {
    return (this.svgRef()?.nativeElement.closest('.plan-viewport') as HTMLElement | null) ?? null;
  }

  private viewportSize() {
    const host = this.viewportHost();
    return { width: host?.clientWidth ?? 0, height: host?.clientHeight ?? 0 };
  }

  viewportCenterPlan(): { x: number; y: number } {
    const host = this.viewportHost();
    if (!host) return { x: 0, y: 0 };
    const r = host.getBoundingClientRect();
    return this.clientToPlan(r.left + r.width / 2, r.top + r.height / 2);
  }

  /** Moves keyboard focus to the plan, where Enter places the chosen plant. */
  focusPlan() {
    this.svgRef()?.nativeElement.focus();
  }

  /** Enter or Space on a bed selects it, as a click does. */
  onBedKey(ev: KeyboardEvent, bedId: string) {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    ev.preventDefault();
    ev.stopPropagation();
    this.focusBed.emit(bedId);
  }

  onPlanKey(ev: KeyboardEvent) {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      this.planActivate.emit();
    }
  }

  clientToPlan(clientX: number, clientY: number): { x: number; y: number } {
    const svg = this.svgRef()?.nativeElement;
    if (!svg) return { x: 0, y: 0 };
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const p = pt.matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  }

  containsPoint(clientX: number, clientY: number): boolean {
    const host = this.viewportHost() ?? this.svgRef()?.nativeElement;
    if (!host) return false;
    const r = host.getBoundingClientRect();
    return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
  }

  geometryOf(bed: LayoutBedDto): BedGeometryDto | null {
    return bed.geometry;
  }

  marginBands(geo: BedGeometryDto): PlanBox[] {
    const spacing = this.probeSpacing();
    return spacing == null ? [] : marginBands(geo, spacing);
  }

  blockMark(
    planting: LayoutPlantingDto,
    geo: BedGeometryDto,
  ): { x: number; y: number; r: number } | null {
    const spacing = this.probeSpacing();
    const place = planting.placement;
    if (spacing == null || !place) return null;
    const need = pairRequiredSpacing(spacing, planting.spacingInches);
    if (need == null) return null;
    const center = localToPlan(geo, place.xInches, place.yInches);
    return { ...center, r: need };
  }

  probeGhost(): { x: number; y: number; r: number; ok: boolean } | null {
    const spacing = this.probeSpacing();
    const point = this.probePoint();
    if (spacing == null || !point) return null;
    const bed = bedAt(this.drawnBeds(), point.x, point.y);
    const ok = bed
      ? catalogDropOutcome(bed, this.plantings(), point.x, point.y, spacing) === 'ok'
      : false;
    return { x: point.x, y: point.y, r: plantingFootprintRadius(spacing), ok };
  }

  placedIn(bedId: string) {
    return this.plantingsByBed().get(bedId) ?? NO_PLANTINGS;
  }

  labelsFor(bedId: string) {
    return this.overviewNamesByBed().get(bedId) ?? NO_NAMES;
  }

  mark(
    planting: LayoutPlantingDto,
    geo: BedGeometryDto,
  ): { x: number; y: number; r: number } | null {
    const preview = this.previewPlant();
    if (preview && preview.id === planting.id) {
      return { x: preview.x, y: preview.y, r: plantingFootprintRadius(planting.spacingInches) };
    }
    const place = planting.placement;
    if (!place) return null;
    const center = localToPlan(geo, place.xInches, place.yInches);
    return { ...center, r: plantingFootprintRadius(planting.spacingInches) };
  }

  markLabel(planting: LayoutPlantingDto, radiusInches: number) {
    return plantingMarkLabel(planting.commonName, radiusInches);
  }

  isPreviewInvalid(plantingId: string) {
    const preview = this.previewPlant();
    return this.previewInvalid() && preview?.id === plantingId;
  }

  plantingLabel(p: LayoutPlantingDto) {
    const name = plantingName(p);
    // Not in the ground yet (ADR 0040): drawn as an outline, and said so.
    return p.plantedOn ? name : `${name}, planned`;
  }

  onPointerDown(ev: PointerEvent) {
    if (ev.button !== 0 && ev.pointerType === 'mouse') return;
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
    this.pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    const [a, b] = this.pointers.size === 2 ? [...this.pointers.values()] : [];
    if (a && b) {
      this.gesture = {
        type: 'pinch',
        startDist: Math.hypot(b.x - a.x, b.y - a.y),
        startScale: this.viewport.currentScale(),
      };
      return;
    }
    const plan = this.clientToPlan(ev.clientX, ev.clientY);
    this.pointerStart = { x: ev.clientX, y: ev.clientY };
    const drag = startDrag({
      beds: this.drawnBeds(),
      walkways: this.drawnWalkways(),
      plantings: this.plantings(),
      plan,
      client: { x: ev.clientX, y: ev.clientY },
      handleInches: HANDLE_INCHES,
      canEdit: this.canEdit(),
      online: this.online(),
      allowBedGeometry: this.allowBedGeometry(),
      allowPlantingDrag: this.allowPlantingDrag(),
      placing: this.probeSpacing() != null,
    });
    if (drag === 'offline') {
      this.offlineRequired.emit();
      this.gesture = null;
      return;
    }
    this.gesture = drag;
    if (drag?.type === 'move-planting') {
      this.previewPlant.set({ id: drag.plantingId, x: plan.x, y: plan.y });
    }
  }

  onPointerMove(ev: PointerEvent) {
    if (this.pointers.has(ev.pointerId)) {
      this.pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    }
    const g = this.gesture;
    if (!g) {
      if (this.probeSpacing() != null) {
        this.probePoint.set(this.clientToPlan(ev.clientX, ev.clientY));
      }
      return;
    }
    if (g.type === 'pinch') {
      this.pinch(g);
      return;
    }
    if (g.type === 'pan') {
      this.viewport.panBy(ev.clientX - g.lastX, ev.clientY - g.lastY);
      this.gesture = { ...g, lastX: ev.clientX, lastY: ev.clientY };
      return;
    }
    const plan = this.clientToPlan(ev.clientX, ev.clientY);
    if (g.type === 'move-planting') {
      this.previewPlant.set({ id: g.plantingId, x: plan.x, y: plan.y });
      this.previewInvalid.set(this.previewWouldBlock(g.plantingId, plan.x, plan.y));
      return;
    }
    if (g.type === 'place-catalog') {
      this.probePoint.set(plan);
      return;
    }
    this.previewGeometry(g, plan);
  }

  private pinch(g: Extract<Gesture, { type: 'pinch' }>) {
    const [a, b] = this.pointers.values();
    if (!a || !b || g.startDist <= 0) return;
    this.viewport.pinchTo(g.startScale, Math.hypot(b.x - a.x, b.y - a.y) / g.startDist);
  }

  /** Draws where the bed or walkway being dragged would land. */
  private previewGeometry(g: PlanDrag, plan: { x: number; y: number }) {
    const preview = dragPreview(g, plan, {
      beds: this.beds(),
      walkways: this.walkways(),
      plot: this.plot(),
      canEdit: this.canEdit(),
      allowBedGeometry: this.allowBedGeometry(),
    });
    if (preview?.kind === 'walkway') this.previewWalkway.set(preview.walkway);
    if (preview?.kind === 'bed') {
      this.previewBed.set({ id: preview.bedId, geometry: preview.geometry });
    }
  }

  onPointerUp(ev: PointerEvent) {
    this.pointers.delete(ev.pointerId);
    const g = this.gesture;
    this.gesture = null;
    const click =
      Math.hypot(ev.clientX - this.pointerStart.x, ev.clientY - this.pointerStart.y) < 8;
    if (g?.type === 'place-catalog') {
      this.planPointer.emit({ clientX: ev.clientX, clientY: ev.clientY });
      return;
    }
    if (!g || g.type === 'pan' || g.type === 'pinch') {
      this.endViewGesture(g, ev, click);
      return;
    }
    const plan = this.clientToPlan(ev.clientX, ev.clientY);
    if (g.type === 'move-planting') {
      this.endPlantingDrag(g, ev, plan, click);
      return;
    }
    if (g.type === 'move-bed' && isClickNotDrag(g.startX, g.startY, plan.x, plan.y)) {
      this.focusBed.emit(g.bedId);
      this.previewBed.set(null);
      return;
    }
    this.endGeometryDrag();
  }

  /** A pan, a pinch, or a press with no drag: clear previews, and a tap selects. */
  private endViewGesture(g: Gesture | null, ev: PointerEvent, click: boolean) {
    if (g) this.viewport.settle();
    this.previewPlant.set(null);
    this.previewInvalid.set(false);
    this.previewBed.set(null);
    this.previewWalkway.set(null);
    if (g?.type !== 'pan' || !click) return;
    if (this.allowPlantingDrag()) {
      this.planPointer.emit({ clientX: ev.clientX, clientY: ev.clientY });
    }
    if (this.showPlantingMarks()) this.emitPlantingSelect(ev.clientX, ev.clientY);
  }

  /** A planting was dragged, or tapped: drop it where it landed, or select it. */
  private endPlantingDrag(
    g: Extract<Gesture, { type: 'move-planting' }>,
    ev: PointerEvent,
    plan: { x: number; y: number },
    click: boolean,
  ) {
    this.previewPlant.set(null);
    this.previewInvalid.set(false);
    if (click && this.showPlantingMarks()) {
      this.selectPlanting.emit(g.plantingId);
      return;
    }
    const overTray = Boolean(
      document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.unplaced-tray'),
    );
    const hit = hitTestPlan({
      beds: this.drawnBeds(),
      plantings: this.plantings(),
      point: plan,
      handleInches: HANDLE_INCHES,
    });
    const target: DropTarget = overTray
      ? { kind: 'tray' }
      : dropTargetAt(hit, this.plantings(), plan);
    this.plantingDrop.emit({ plantingId: g.plantingId, before: g.before, target });
    if (target.kind === 'empty') this.missedBed.emit();
    this.gestureEnd.emit();
  }

  /** A bed or walkway was moved or resized: save where it landed. */
  private endGeometryDrag() {
    const walkway = this.previewWalkway();
    const bed = this.previewBed();
    this.previewWalkway.set(null);
    this.previewBed.set(null);
    if (walkway) this.walkwayGeometry.emit({ walkway });
    if (bed) this.bedGeometry.emit({ bedId: bed.id, geometry: bed.geometry });
    this.gestureEnd.emit();
  }

  private previewWouldBlock(plantingId: string, planX: number, planY: number): boolean {
    const planting = this.plantings().find((p) => p.id === plantingId);
    if (!planting) return false;
    const others = this.plantings().filter((p) => p.id !== plantingId);
    const bed = bedAt(this.drawnBeds(), planX, planY);
    if (!bed) return true;
    return catalogDropOutcome(bed, others, planX, planY, planting.spacingInches ?? 12) !== 'ok';
  }

  private emitPlantingSelect(clientX: number, clientY: number) {
    const plan = this.clientToPlan(clientX, clientY);
    const hit = hitTestPlan({
      beds: this.drawnBeds(),
      plantings: this.plantings(),
      point: plan,
      handleInches: HANDLE_INCHES,
    });
    this.selectPlanting.emit(hit.kind === 'planting' ? hit.plantingId : null);
  }
}
