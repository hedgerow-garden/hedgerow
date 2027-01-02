import { plantName } from '@hedgerow/shared-types';
import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  OnInit,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  areaSoilTestFor,
  catalogDropOutcome,
  directSeedPlanting,
  fitsInBed,
  plannedForBed,
  plantingDropOutcome,
  remainingGridCount,
  rootstockOptions,
  plantTreeInBed,
  treePlanting,
  treeSpacingInches,
  waitingTransplants,
  type RootstockOptionGroup,
} from '@hedgerow/garden-layout';
import { formatLength, formatSpacing } from '@hedgerow/units';
import { applyPlantingDrop, type DropTarget } from '@hedgerow/garden-layout/drop';
import { dropTargetAt } from '@hedgerow/garden-layout/plan-drawing';
import { hitTestPlan } from '@hedgerow/garden-layout/hit-test';
import { planToLocal } from '@hedgerow/garden-layout/plan-coords';
import type {
  LayoutPlantingDto,
  PlantSummaryDto,
  PropertyAreaDto,
  SoilTestDto,
} from '@hedgerow/shared-types';
import { ROOTSTOCK_LABELS, ROOTSTOCKS, rootstockChoice } from '@hedgerow/shared-types';
import { GardenPlanCanvas } from './garden-plan-canvas';
import { PlantingTray } from '@hedgerow/web-planner-ui';
import { PlannerDraftService } from '@hedgerow/web-planner-data-access';
import { BedPlantPanel } from './bed-plant-panel';
import { BedPlantingsList, SeedToSow } from '@hedgerow/web-planner-ui';
import { PlanSaveStatus } from './plan-save-status';
import { SeasonPicker } from '@hedgerow/web-shared-ui';
import { SoilTestPanel } from '@hedgerow/web-planner-ui';
import { PestSightingsPanel } from '@hedgerow/web-care-feature-pest-sightings';
import { OnlineRequiredError, GardensApiService } from '@hedgerow/web-gardens-data-access';
import { NoticeService, PlaceMarker } from '@hedgerow/web-shared-ui';
import { AuthApiService, errorMessage } from '@hedgerow/web-shared-data-access';
import { localIso } from '@hedgerow/web-shared-util';

@Component({
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    GardenPlanCanvas,
    PlantingTray,
    PlaceMarker,
    BedPlantPanel,
    BedPlantingsList,
    SeedToSow,
    PlanSaveStatus,
    SeasonPicker,
    SoilTestPanel,
    PestSightingsPanel,
  ],
  templateUrl: './garden-bed-view.page.html',
})
export class GardenBedViewPage implements OnInit {
  readonly plantName = plantName;
  private readonly planner = inject(PlannerDraftService);
  private readonly gardensApi = inject(GardensApiService);
  readonly notices = inject(NoticeService);
  readonly units = inject(AuthApiService).units;
  private readonly route = inject(ActivatedRoute);
  private readonly canvas = viewChild(GardenPlanCanvas);

  gardenId = '';
  bedId = '';
  /** A pest a Scout task's Found named; the sighting form opens with it. */
  scoutPest: string | null = null;
  gardenName = signal('Garden');
  readonly draft = this.planner.draft;
  readonly loading = this.planner.loading;
  readonly flags = this.planner.flags;
  status = signal('');
  selectedPlantingId = signal<string | null>(null);
  online = signal(typeof navigator === 'undefined' || navigator.onLine);
  gardenZone = signal<number | undefined>(undefined);
  /** The rootstock, by name, for the next tree placed in this bed; it sets the bed's size. */
  rootstock = signal(ROOTSTOCK_LABELS.semiDwarf);
  armedPlant = signal<PlantSummaryDto | null>(null);
  /** The property's areas, for the name of the area whose soil test applies. */
  areas = signal<PropertyAreaDto[]>([]);
  private trayDrag: { plantingId: string; before: LayoutPlantingDto } | null = null;
  private panelDrag: { plant: PlantSummaryDto; x: number; y: number } | null = null;

  /** The plantings in this bed, for a pest sighting to name one (ADR 0051). */
  readonly pestPlantings = computed(() =>
    this.inBed().map((p) => ({ id: p.id, name: plantName(p), cropId: p.cropId ?? null })),
  );

  ngOnInit() {
    this.gardenId = this.route.snapshot.paramMap.get('id') ?? '';
    this.bedId = this.route.snapshot.paramMap.get('bedId') ?? '';
    this.scoutPest = this.route.snapshot.queryParamMap.get('pest');
    if (this.gardenId) void this.load();
  }

  @HostListener('window:online')
  onWindowOnline() {
    this.online.set(true);
  }

  @HostListener('window:offline')
  onWindowOffline() {
    this.online.set(false);
  }

  @HostListener('document:pointerup', ['$event'])
  onDocumentPointerUp(ev: PointerEvent) {
    const panel = this.panelDrag;
    if (panel) {
      this.panelDrag = null;
      const moved = Math.hypot(ev.clientX - panel.x, ev.clientY - panel.y) >= 8;
      if (!moved) {
        this.armedPlant.set(panel.plant);
        return;
      }
      this.tryCatalogPlace(ev.clientX, ev.clientY, panel.plant);
      return;
    }
    const drag = this.trayDrag;
    if (drag) {
      this.trayDrag = null;
      const d = this.draft();
      if (!d) return;
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      if (el?.closest('.unplaced-tray')) {
        this.applyDrop(drag.plantingId, drag.before, { kind: 'tray' });
        return;
      }
      const canvas = this.canvas();
      if (canvas?.containsPoint(ev.clientX, ev.clientY)) {
        const plan = canvas.clientToPlan(ev.clientX, ev.clientY);
        const hit = hitTestPlan({
          beds: this.bedList(),
          plantings: d.plantings,
          point: plan,
          handleInches: 8,
        });
        const target = dropTargetAt(hit, d.plantings, plan);
        if (target.kind === 'empty') this.onMissedBed();
        this.applyDrop(drag.plantingId, drag.before, target);
        return;
      }
      this.applyDrop(drag.plantingId, drag.before, { kind: 'empty' });
      this.onMissedBed();
    }
  }

  bed() {
    return this.draft()?.beds.find((b) => b.id === this.bedId) ?? null;
  }

  canEdit() {
    const role = this.draft()?.myRole;
    return role === 'owner' || role === 'collaborator';
  }

  /** Its area's latest soil test, which applies while the bed has none of its own. */
  areaSoilTest(): { name: string; test: SoilTestDto } | null {
    const bed = this.bed();
    return bed ? areaSoilTestFor(bed, this.areas(), this.draft()?.areaSoilTests) : null;
  }

  trayPlantings() {
    return waitingTransplants(this.draft()?.plantings ?? []);
  }

  /** Planned direct seeds this bed can take (ADR 0040); one dragged off its plan comes back here. */
  plannedPlantings() {
    return plannedForBed(this.draft()?.plantings ?? [], this.bedId);
  }

  inBed() {
    return this.draft()?.plantings.filter((p) => p.placement?.bedId === this.bedId) ?? [];
  }

  /** The tree growing in this bed, if it has one. */
  bedTree(): LayoutPlantingDto | null {
    return this.inBed().find((p) => p.plantType === 'tree') ?? null;
  }

  /** Whose rootstocks the panel offers: the bed's tree, else a tree waiting to be placed. */
  rootstockSource(): LayoutPlantingDto | PlantSummaryDto | null {
    const picked = this.armedPlant();
    return this.bedTree() ?? (picked?.plantType === 'tree' ? picked : null);
  }

  /** The bed's tree's rootstock, or the one chosen for the next tree. */
  shownRootstock(): string {
    const tree = this.bedTree();
    if (tree) return tree.rootstock ?? ROOTSTOCK_LABELS.semiDwarf;
    // A named rootstock picked for another tree: the next one gets semi-dwarf, as placeTree does.
    return rootstockChoice(this.rootstockSource() ?? {}, this.rootstock())
      ? this.rootstock()
      : ROOTSTOCK_LABELS.semiDwarf;
  }

  rootstockGroups(): RootstockOptionGroup[] {
    const source = this.rootstockSource();
    if (source) return rootstockOptions(source);
    // No tree yet: only the size classes, which every tree has.
    return ROOTSTOCKS.map((sizeClass) => ({
      sizeClass,
      label: ROOTSTOCK_LABELS[sizeClass],
      options: [{ value: ROOTSTOCK_LABELS[sizeClass], label: ROOTSTOCK_LABELS[sizeClass] }],
    }));
  }

  /**
   * A rootstock picked in the panel: for the next tree, or for the bed's
   * tree, whose bed then takes its spacing around the same center.
   */
  onRootstock(name: string) {
    const tree = this.bedTree();
    if (!tree) {
      this.rootstock.set(name);
      return;
    }
    const choice = rootstockChoice(tree, name);
    const spacing = choice && treeSpacingInches(tree, choice);
    if (!choice || !spacing) return;
    const d = this.draft();
    if (!d) return;
    this.planner.edit(plantTreeInBed(d, this.bedId, { ...tree, rootstock: choice.name }, spacing));
    this.refreshFlags();
  }

  slotsLeft(plant: PlantSummaryDto): number {
    const geo = this.bed()?.geometry;
    if (!geo) return 0;
    return remainingGridCount(
      geo.lengthInches,
      geo.widthInches,
      plant.spacingInches,
      this.inBed().flatMap((planting) =>
        planting.placement
          ? [
              {
                xInches: planting.placement.xInches,
                yInches: planting.placement.yInches,
                spacingInches: planting.spacingInches,
              },
            ]
          : [],
      ),
    );
  }

  selectedPlantingName() {
    const id = this.selectedPlantingId();
    if (!id) return '';
    const planting = this.draft()?.plantings.find((p) => p.id === id);
    return planting ? plantName(planting) : '';
  }

  onSelectPlanting(id: string | null) {
    this.selectedPlantingId.set(id);
  }

  /** Plans the next season, or goes back to this one (ADR 0040). */
  async pickSeason(year: number) {
    try {
      await this.planner.setSeason(year);
    } catch (err) {
      this.notices.error(errorMessage(err, 'Something went wrong'));
    }
  }

  zoomIn() {
    this.canvas()?.zoomIn();
  }

  zoomOut() {
    this.canvas()?.zoomOut();
  }

  fit() {
    this.canvas()?.fit();
  }

  emptyPlantingBody() {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return new OnlineRequiredError().message;
    }
    return this.canEdit()
      ? 'Direct seed in this bed or add transplants, then place them here.'
      : 'Nothing is planted in this bed yet.';
  }

  async load() {
    const [, detail, areas] = await Promise.all([
      this.planner.load(this.gardenId, { reuseDirty: true }),
      this.gardensApi.detail(this.gardenId),
      // Offline or refused: the bed's own soil test still shows.
      this.gardensApi.areas(this.gardenId).catch(() => []),
    ]);
    this.areas.set(areas);
    await this.planner.syncWaitingTransplants();
    if (detail) {
      this.gardenName.set(detail.name);
      this.gardenZone.set(detail.hardinessZone ?? undefined);
    }
  }

  onArmPointerDown(ev: PointerEvent, plant: PlantSummaryDto) {
    if (!this.guardMutate()) return;
    if (ev.button !== 0 && ev.pointerType === 'mouse') return;
    ev.preventDefault();
    // Capture so drag-from-Place reaches the bed (same pattern as waiting transplants).
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
    this.panelDrag = { plant, x: ev.clientX, y: ev.clientY };
  }

  /** Place from the keyboard: choose the plant, then Enter on the plan puts it in the middle. */
  onArmKey(plant: PlantSummaryDto) {
    if (!this.guardMutate()) return;
    this.armedPlant.set(plant);
    this.canvas()?.focusPlan();
  }

  onPlanActivate() {
    const plant = this.armedPlant();
    const canvas = this.canvas();
    if (!plant || !canvas) return;
    const center = canvas.viewportCenterPlan();
    this.placeCatalogAtPlan(center.x, center.y, plant);
  }

  onPlanPointer(ev: { clientX: number; clientY: number }) {
    const plant = this.armedPlant();
    if (!plant) return;
    this.tryCatalogPlace(ev.clientX, ev.clientY, plant);
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    this.armedPlant.set(null);
  }

  private tryCatalogPlace(clientX: number, clientY: number, plant: PlantSummaryDto) {
    const canvas = this.canvas();
    if (!canvas?.containsPoint(clientX, clientY)) {
      this.rejectCatalog('miss', plant.spacingInches);
      return;
    }
    const plan = canvas.clientToPlan(clientX, clientY);
    this.placeCatalogAtPlan(plan.x, plan.y, plant);
  }

  private placeCatalogAtPlan(planX: number, planY: number, plant: PlantSummaryDto) {
    const d = this.draft();
    const bed = this.bed();
    if (!d || !bed?.geometry || !this.guardMutate()) return;
    if (plant.plantType === 'tree' && bed.station === 'tree') {
      this.placeTree(plant);
      return;
    }
    const outcome = catalogDropOutcome(
      bed,
      d.plantings,
      { x: planX, y: planY },
      plant.spacingInches,
    );
    if (outcome !== 'ok') {
      this.rejectCatalog(outcome, plant.spacingInches);
      return;
    }
    const planting = directSeedPlanting(plant, {
      id: crypto.randomUUID(),
      bedId: bed.id,
      at: planToLocal(bed.geometry, planX, planY),
    });
    this.planner.edit({ ...d, plantings: [planting, ...d.plantings] });
    this.armedPlant.set(null);
    this.refreshFlags();
  }

  /** This page's bed, as the list a hit test takes; empty before it loads. */
  private bedList() {
    const bed = this.bed();
    return bed ? [bed] : [];
  }

  /**
   * A tree goes in the middle of its bed, and the bed takes the tree's
   * spacing on the chosen rootstock. Underplanting keeps its place.
   */
  private placeTree(plant: PlantSummaryDto) {
    const d = this.draft();
    const bed = this.bed();
    if (!d || !bed?.geometry) return;
    if (d.plantings.some((p) => p.bedId === bed.id && p.plantType === 'tree')) {
      this.armedPlant.set(null);
      this.notices.error('A tree bed holds one tree');
      return;
    }
    const tree = treePlanting(plant, {
      id: crypto.randomUUID(),
      bedId: bed.id,
      rootstock: this.rootstock(),
    });
    if (tree?.spacingInches == null) return;
    this.planner.edit(plantTreeInBed(d, bed.id, tree, tree.spacingInches));
    this.armedPlant.set(null);
    this.refreshFlags();
  }

  private rejectCatalog(outcome: 'miss' | 'spacing' | 'fit', spacingInches: number | null) {
    this.armedPlant.set(null);
    if (outcome === 'miss') this.notices.miss('Place it inside the bed');
    else if (outcome === 'spacing') this.notices.error('Too close to another plant');
    else this.notices.error(this.fitMessage(spacingInches));
  }

  spacing(inches: number | null | undefined): string {
    return inches == null ? '' : formatSpacing(inches, this.units());
  }

  /** A plant too big for the whole bed, or one placed too near its edge. */
  private fitMessage(spacingInches: number | null): string {
    const geo = this.bed()?.geometry;
    if (
      geo &&
      spacingInches !== null &&
      !fitsInBed(geo.lengthInches, geo.widthInches, spacingInches)
    ) {
      return `Too big for this bed: needs ${formatLength(spacingInches, this.units())} of space`;
    }
    return 'Too close to the bed edge. Move it further in';
  }

  async removeFromBed(planting: LayoutPlantingDto) {
    if (!this.guardMutate()) return;
    if (planting.startMethod === 'direct_seed' && this.planner.isSavedPlanting(planting.id)) {
      // A confirmed delete happens now; Undo does not bring it back.
      try {
        await this.planner.deletePlantingNow(planting.id);
      } catch (err) {
        this.notices.error(errorMessage(err, 'Something went wrong'));
      }
    } else if (planting.startMethod === 'direct_seed') {
      const d = this.draft();
      if (!d) return;
      this.planner.edit({ ...d, plantings: d.plantings.filter((p) => p.id !== planting.id) });
    } else {
      this.applyDrop(planting.id, planting, { kind: 'tray' });
    }
    this.refreshFlags();
  }

  /** Sown or planted out today (ADR 0040): its care starts from today. */
  async markPlanted(planting: LayoutPlantingDto) {
    if (!this.guardMutate()) return;
    try {
      await this.planner.markPlantedNow(planting.id, localIso());
      this.notices.success(`${plantName(planting)} planted`);
    } catch (err) {
      this.notices.error(errorMessage(err, 'Something went wrong'));
    }
  }

  onTrayStart(ev: { plantingId: string }) {
    const d = this.draft();
    const before = d?.plantings.find((p) => p.id === ev.plantingId);
    if (!before || !this.guardMutate()) return;
    this.trayDrag = { plantingId: before.id, before };
  }

  onPlantingDrop(ev: { plantingId: string; before: LayoutPlantingDto; target: DropTarget }) {
    if (!this.guardMutate()) return;
    this.applyDrop(ev.plantingId, ev.before, ev.target);
  }

  onMissedBed() {
    this.notices.miss('Drop missed a bed');
  }

  onOfflineRequired() {
    this.notices.error(new OnlineRequiredError().message);
  }

  refreshFlags() {
    this.planner.refreshFlags();
  }

  private applyDrop(plantingId: string, before: LayoutPlantingDto, target: DropTarget) {
    const d = this.draft();
    if (!d) return;
    const plantings = applyPlantingDrop({
      plantings: d.plantings,
      beds: d.beds,
      plantingId,
      before,
      target,
      selectedBedId: this.bedId,
    });
    if (target.kind === 'bed') {
      const outcome = plantingDropOutcome(d.beds, plantings, plantingId);
      if (outcome !== 'ok') {
        this.rejectCatalog(outcome, before.spacingInches);
        return;
      }
    }
    this.planner.edit({
      ...d,
      plantings,
    });
    this.refreshFlags();
  }

  private guardMutate(): boolean {
    if (!this.canEdit()) return false;
    if (!this.online() || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      this.onOfflineRequired();
      return false;
    }
    return true;
  }
}
