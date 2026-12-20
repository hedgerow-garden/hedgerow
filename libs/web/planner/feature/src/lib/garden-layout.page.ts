import {
  ChangeDetectionStrategy,
  computed,
  Component,
  HostListener,
  OnInit,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  areaSoilTestFor,
  drawableBeds,
  fitWalkwayToPlot,
  fitBedToPlot,
  originFromCenter,
  withoutBed,
  withSoilTest,
} from '@hedgerow/garden-layout';
import { rotateBed90 } from '@hedgerow/garden-layout/rotate';
import type {
  BedGeometryDto,
  GardenLayoutDto,
  BedSite,
  LayoutWalkwayDto,
  LayoutBedDto,
  PropertyAreaDto,
  SoilTestCreateDto,
  SoilTestDto,
  SoilTestOwner,
  TrayDto,
} from '@hedgerow/shared-types';
import { mulchOrNone } from '@hedgerow/shared-types';
import { GardenPlanCanvas } from './garden-plan-canvas';
import {
  LayoutNewBedForm,
  LayoutNewWalkwayForm,
  type NewBed,
  type NewPlot,
} from './layout-add-forms';
import { LayoutBedInspector, type BedSettingsPatch } from './layout-bed-inspector';
import { LayoutAreasList, LayoutBedsList, LayoutWalkwaysList } from './layout-lists';
import { PlanSaveStatus } from './plan-save-status';
import { SeasonPicker } from '@hedgerow/web-shared-ui';
import { LayoutApiService, PlannerDraftService } from '@hedgerow/web-planner-data-access';
import { PlantingsApiService } from '@hedgerow/web-plantings-data-access';
import { GardensApiService, OnlineRequiredError } from '@hedgerow/web-gardens-data-access';
import { EmptyState, NoticeService, PlaceMarker } from '@hedgerow/web-shared-ui';
import { errorMessage } from '@hedgerow/web-shared-data-access';

@Component({
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    GardenPlanCanvas,
    PlaceMarker,
    EmptyState,
    LayoutNewBedForm,
    LayoutNewWalkwayForm,
    LayoutBedInspector,
    LayoutBedsList,
    LayoutWalkwaysList,
    PlanSaveStatus,
    SeasonPicker,
    LayoutAreasList,
  ],
  templateUrl: './garden-layout.page.html',
})
export class GardenLayoutPage implements OnInit {
  private readonly api = inject(LayoutApiService);
  private readonly gardensApi = inject(GardensApiService);
  private readonly bedsApi = inject(PlantingsApiService);
  readonly planner = inject(PlannerDraftService);
  readonly notices = inject(NoticeService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly canvas = viewChild(GardenPlanCanvas);
  gardenId = '';
  gardenName = signal('Garden');
  plotLength = signal<number | null>(null);
  plotWidth = signal<number | null>(null);
  readonly draft = this.planner.draft;
  readonly loading = this.planner.loading;
  readonly flags = this.planner.flags;
  error = signal('');
  status = signal('');
  needsSite = signal(false);
  selectedId = signal<string | null>(null);
  readonly addMenuOpen = signal(false);
  /** The create form open in the side panel, chosen from the Add menu. */
  readonly adding = signal<'bed' | 'tray' | 'walkway' | null>(null);
  online = signal(typeof navigator === 'undefined' || navigator.onLine);
  trayName = '';
  readonly areas = signal<PropertyAreaDto[]>([]);
  /** False until the first areas request settles, so "Add vegetable garden" cannot duplicate one not yet shown. */
  readonly areasLoaded = signal(false);
  readonly trays = signal<TrayDto[]>([]);
  atGardenEdge() {
    return this.canvas()?.atPlotEdge() ?? false;
  }

  ngOnInit() {
    this.gardenId = this.route.snapshot.paramMap.get('id') ?? '';
    if (this.gardenId) void this.load();
  }

  @HostListener('document:keydown.escape')
  closeAddMenu() {
    this.addMenuOpen.set(false);
  }

  @HostListener('window:online')
  onWindowOnline() {
    this.online.set(true);
  }

  @HostListener('window:offline')
  onWindowOffline() {
    this.online.set(false);
  }

  canEdit() {
    const role = this.draft()?.myRole;
    return role === 'owner' || role === 'collaborator';
  }

  sizedBeds() {
    return drawableBeds(this.draft()?.beds ?? []);
  }

  openBed(id: string) {
    if (!id) return;
    void this.router.navigate(['/gardens', this.gardenId, 'layout', 'beds', id]);
  }

  editGeometry(id: string) {
    this.adding.set(null);
    this.selectedId.set(id);
  }

  /** The open create form; an empty property opens on the bed form. */
  addingNow() {
    return this.adding() ?? (this.draft()?.beds.length ? null : 'bed');
  }

  startAdding(kind: 'bed' | 'tray' | 'walkway') {
    this.addMenuOpen.set(false);
    this.selectedId.set(null);
    this.adding.set(kind);
  }

  selectedBed() {
    const id = this.selectedId();
    return id ? (this.draft()?.beds.find((b) => b.id === id) ?? null) : null;
  }

  /** A bed the server has, so its name and settings can be changed now. */
  isSaved(bed: LayoutBedDto) {
    return this.planner.isSavedBed(bed.id);
  }

  async saveBedSettings(bed: LayoutBedDto, patch: BedSettingsPatch) {
    this.error.set('');
    const name = (patch.name ?? bed.name).trim();
    if (!name) return;
    const sun =
      patch.sun === undefined
        ? undefined
        : patch.sun === 'full' || patch.sun === 'part' || patch.sun === 'shade'
          ? patch.sun
          : null;
    const site: BedSite | undefined =
      patch.site === undefined ? undefined : patch.site === 'raised' ? 'raised' : 'in_ground';
    const mulch = patch.mulch === undefined ? undefined : mulchOrNone(patch.mulch);
    try {
      await this.bedsApi.renameBed(this.gardenId, bed.id, name, sun, { site, mulch });
      const d = this.draft();
      if (!d) return;
      // Name and settings are not part of the layout save, so this keeps the draft clean.
      this.planner.setDraft({
        ...d,
        beds: d.beds.map((b) =>
          b.id === bed.id
            ? {
                ...b,
                name,
                ...(sun !== undefined ? { sun } : {}),
                ...(site ? { site } : {}),
                ...(mulch ? { mulch } : {}),
              }
            : b,
        ),
      });
    } catch (err) {
      this.fail(err);
    }
  }

  /** Records a soil test of an area or a bed; it shows once it is the latest. */
  readonly saveSoilTest = async (
    owner: SoilTestOwner,
    test: SoilTestCreateDto,
  ): Promise<boolean> => {
    try {
      const saved = await this.bedsApi.recordSoilTest(this.gardenId, owner, test);
      this.setSoilTest(owner, (current) =>
        !current || saved.testedOn >= current.testedOn ? saved : current,
      );
      this.notices.success('Soil test saved');
      return true;
    } catch (err) {
      this.fail(err);
      return false;
    }
  };

  readonly deleteSoilTest = async (owner: SoilTestOwner, test: SoilTestDto): Promise<boolean> => {
    try {
      const latest = await this.bedsApi.deleteSoilTest(this.gardenId, owner, test.id);
      this.setSoilTest(owner, () => latest);
      return true;
    } catch (err) {
      this.fail(err);
      return false;
    }
  };

  async renamePlantingArea({ area, name }: { area: PropertyAreaDto; name: string }) {
    if (!this.guardMutate()) return;
    try {
      await this.gardensApi.renameArea(this.gardenId, area.id, name);
      await this.loadAreas();
      this.notices.success(`Renamed to ${name}`);
    } catch (err) {
      this.fail(err);
    }
  }

  async deletePlantingArea(area: PropertyAreaDto) {
    if (!this.guardMutate()) return;
    try {
      await this.gardensApi.deleteArea(this.gardenId, area.id);
      await this.loadAreas();
      this.notices.success(`${area.name} deleted`);
    } catch (err) {
      this.fail(err);
    }
  }

  /** Moves a bed to another area; resolves false when the area refused it. */
  readonly moveBed = async (bed: LayoutBedDto, areaId: string): Promise<boolean> => {
    if (!this.guardMutate()) return false;
    try {
      const moved = await this.gardensApi.moveBed(this.gardenId, bed, areaId);
      const d = this.draft();
      if (d) {
        // Not part of the layout save, so this keeps the draft clean.
        this.planner.setDraft({
          ...d,
          beds: d.beds.map((b) =>
            b.id === bed.id
              ? { ...b, areaId: moved.areaId ?? areaId, station: moved.station ?? null }
              : b,
          ),
        });
        this.refreshFlags();
      }
      const area = this.areas().find((a) => a.id === areaId);
      this.notices.success(`${bed.name} moved to ${area?.name ?? 'the area'}`);
      return true;
    } catch (err) {
      this.fail(err);
      return false;
    }
  };

  /** Areas a bed can move to: any but a greenhouse, which holds trays. */
  bedAreas(): PropertyAreaDto[] {
    return this.areas().filter((area) => area.kind !== 'greenhouse');
  }

  /** The area test that applies to each bed without its own, by bed id. */
  private readonly inherited = computed(() => {
    const byBed = new Map<string, { name: string; test: SoilTestDto }>();
    const d = this.draft();
    for (const bed of d?.beds ?? []) {
      const found = areaSoilTestFor(bed, this.areas(), d?.areaSoilTests);
      if (found) byBed.set(bed.id, found);
    }
    return byBed;
  });

  inheritedSoilTest(bed: LayoutBedDto): { name: string; test: SoilTestDto } | null {
    return this.inherited().get(bed.id) ?? null;
  }

  /** Soil tests are not part of the layout save, so this keeps the draft clean. */
  private setSoilTest(
    owner: SoilTestOwner,
    next: (current: SoilTestDto | null) => SoilTestDto | null,
  ) {
    const d = this.draft();
    if (!d) return;
    this.planner.setDraft(withSoilTest(d, owner, next));
    this.refreshFlags();
  }

  /** Plans the next season, or goes back to this one (ADR 0040). */
  async pickSeason(year: number) {
    try {
      await this.planner.setSeason(year);
    } catch (err) {
      this.notices.error(errorMessage(err, 'Could not update layout'));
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

  patchSelected(patch: Partial<BedGeometryDto>) {
    if (!this.guardMutate()) {
      const d = this.draft();
      if (d) this.planner.setDraft({ ...d, beds: d.beds.map((b) => ({ ...b })) });
      return;
    }
    const id = this.selectedId();
    const d = this.draft();
    if (!id || !d) return;
    const snapSize = patch.lengthInches !== undefined || patch.widthInches !== undefined;
    this.planner.edit({
      ...d,
      beds: d.beds.map((b) =>
        b.id === id && b.geometry
          ? { ...b, geometry: this.placeBed({ ...b.geometry, ...patch }, snapSize) }
          : b,
      ),
    });
    this.refreshFlags();
  }

  rotateSelected() {
    if (!this.guardMutate()) return;
    const id = this.selectedId();
    const d = this.draft();
    if (!id || !d) return;
    this.planner.edit({
      ...d,
      beds: d.beds.map((b) =>
        // false: keep length and width. Only the origin shifts to stay inside the plot.
        b.id === id && b.geometry
          ? { ...b, geometry: this.placeBed(rotateBed90(b.geometry), false) }
          : b,
      ),
    });
    this.refreshFlags();
  }

  emptyBedBody() {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return new OnlineRequiredError().message;
    }
    return 'Add a named bed with length and width to draw the garden to scale.';
  }

  async load() {
    this.needsSite.set(false);
    const [, detail] = await Promise.all([
      this.planner.load(this.gardenId, { reuseDirty: true }),
      this.gardensApi.detail(this.gardenId),
    ]);
    if (detail) {
      this.gardenName.set(detail.name);
      this.plotLength.set(detail.lengthInches ?? null);
      this.plotWidth.set(detail.widthInches ?? null);
      this.needsSite.set(!detail.frostFree && (!detail.lastFrost || !detail.firstFrost));
    }
    await this.loadAreas();
  }

  async loadAreas() {
    try {
      const [areas, trays] = await Promise.all([
        this.gardensApi.areas(this.gardenId),
        this.gardensApi.trays(this.gardenId),
      ]);
      this.areas.set(areas);
      this.trays.set(trays);
    } catch (err) {
      this.error.set(errorMessage(err, 'Could not update layout'));
    } finally {
      this.areasLoaded.set(true);
    }
  }

  async addVegetable() {
    this.addMenuOpen.set(false);
    this.error.set('');
    if (!this.guardMutate()) return;
    try {
      await this.gardensApi.createArea(this.gardenId, 'vegetable');
      await this.loadAreas();
    } catch (err) {
      this.error.set(errorMessage(err, 'Could not update layout'));
    }
  }

  /**
   * In a fruit garden: a tree bed (8 × 8 ft), or a row of canes, bushes, or
   * vines (10 × 3 ft).
   */
  addStation(station: 'tree' | 'berry') {
    this.addMenuOpen.set(false);
    const tree = station === 'tree';
    this.createBed({
      name: tree ? 'Tree' : 'Fruit row',
      lengthInches: tree ? 96 : 120,
      widthInches: tree ? 96 : 36,
      site: 'in_ground',
      mulch: 'none',
      station,
    });
  }

  async addTray() {
    this.error.set('');
    if (!this.guardMutate()) return;
    const name = this.trayName.trim() || 'Tray';
    try {
      await this.gardensApi.createTray(this.gardenId, name);
      this.trayName = '';
      this.adding.set(null);
      await this.loadAreas();
    } catch (err) {
      this.error.set(errorMessage(err, 'Could not update layout'));
    }
  }

  createBed(bed: NewBed & { station?: 'tree' | 'berry' }) {
    const d = this.draft();
    if (!d) return;
    this.error.set('');
    this.status.set('');
    if (!this.guardMutate()) return;
    const { name, lengthInches: length, widthInches: width, site, mulch, station } = bed;
    const id = crypto.randomUUID();
    const center = this.canvas()?.viewportCenterPlan() ?? { x: 0, y: 0 };
    const origin = originFromCenter(center.x, center.y, length, width);
    const geometry = this.placeBed(
      {
        originXInches: origin.originXInches,
        originYInches: origin.originYInches,
        lengthInches: length,
        widthInches: width,
        orientation: 0,
      },
      true,
    );
    this.planner.edit({
      ...d,
      beds: [
        ...d.beds,
        {
          id,
          name,
          geometry,
          site,
          mulch,
          ...(station ? { station } : {}),
        },
      ],
    });
    this.adding.set(null);
    this.editGeometry(id);
    this.refreshFlags();
  }

  createWalkway(plot: NewPlot) {
    const d = this.draft();
    if (!d || !this.guardMutate()) return;
    const { name, lengthInches: length, widthInches: width } = plot;
    const id = crypto.randomUUID();
    const center = this.canvas()?.viewportCenterPlan() ?? { x: 0, y: 0 };
    const origin = originFromCenter(center.x, center.y, length, width);
    const placed = this.placeWalkway({
      id,
      name,
      originXInches: origin.originXInches,
      originYInches: origin.originYInches,
      lengthInches: length,
      widthInches: width,
    });
    this.planner.edit({ ...d, areas: [...(d.areas ?? []), placed] });
    this.adding.set(null);
  }

  async deleteWalkway(walkway: LayoutWalkwayDto) {
    this.error.set('');
    if (!this.guardMutate()) return;
    const d = this.draft();
    if (!d) return;
    const inSaved = this.planner.isSavedWalkway(walkway.id);
    const without = (l: GardenLayoutDto): GardenLayoutDto => ({
      ...l,
      areas: (l.areas ?? []).filter((w) => w.id !== walkway.id),
    });
    if (!inSaved) {
      this.planner.edit(without(d));
      return;
    }
    await this.notices.run('delete-walkway', async () => {
      try {
        await this.planner.flush();
        await this.api.deleteWalkway(this.gardenId, walkway.id);
        this.planner.applyServerChange(without);
      } catch (err) {
        this.fail(err);
      }
    });
  }

  async deleteBed(bed: LayoutBedDto) {
    this.error.set('');
    if (!this.guardMutate()) return;
    if (!this.planner.isSavedBed(bed.id)) {
      const d = this.draft();
      if (d) this.planner.edit(withoutBed(d, bed.id));
      return;
    }
    await this.notices.run('delete-bed', async () => {
      try {
        await this.planner.flush();
        await this.api.deleteBed(this.gardenId, bed.id);
        this.planner.applyServerChange((l) => withoutBed(l, bed.id));
      } catch (err) {
        this.fail(err);
      }
    });
  }

  onBedGeometry(ev: { bedId: string; geometry: BedGeometryDto }) {
    if (!this.guardMutate()) return;
    const d = this.draft();
    if (!d) return;
    const current = d.beds.find((b) => b.id === ev.bedId)?.geometry;
    const snapSize =
      !current ||
      current.lengthInches !== ev.geometry.lengthInches ||
      current.widthInches !== ev.geometry.widthInches;
    this.planner.edit({
      ...d,
      beds: d.beds.map((b) =>
        b.id === ev.bedId ? { ...b, geometry: this.placeBed(ev.geometry, snapSize) } : b,
      ),
    });
  }

  onWalkwayGeometry({ walkway }: { walkway: LayoutWalkwayDto }) {
    if (!this.guardMutate()) return;
    const d = this.draft();
    if (!d) return;
    this.planner.edit({
      ...d,
      areas: (d.areas ?? []).map((w) => (w.id === walkway.id ? this.placeWalkway(walkway) : w)),
    });
  }

  onOfflineRequired() {
    this.fail(new OnlineRequiredError());
  }

  refreshFlags() {
    this.planner.refreshFlags();
  }

  /** Garden length and width, when the gardener set them. The camera is not a boundary. */
  private configuredPlot() {
    const length = this.plotLength();
    const width = this.plotWidth();
    if (length == null || width == null) return null;
    return { x: 0, y: 0, w: length, h: width };
  }

  private placeBed(geo: BedGeometryDto, snapSize: boolean): BedGeometryDto {
    return fitBedToPlot(geo, this.configuredPlot(), snapSize);
  }

  /** A walkway kept inside the garden; its size snaps only when it changed. */
  private placeWalkway(walkway: LayoutWalkwayDto): LayoutWalkwayDto {
    const current = this.draft()?.areas.find((item) => item.id === walkway.id);
    const snapSize =
      !current ||
      current.lengthInches !== walkway.lengthInches ||
      current.widthInches !== walkway.widthInches;
    return fitWalkwayToPlot(walkway, this.configuredPlot(), snapSize);
  }

  private fail(err: unknown) {
    this.notices.error(errorMessage(err, 'Could not update layout'));
  }

  private guardMutate(): boolean {
    if (!this.canEdit()) return false;
    try {
      this.assertOnline();
      return true;
    } catch (err) {
      this.fail(err);
      return false;
    }
  }

  private assertOnline() {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new OnlineRequiredError();
    }
  }
}
