import { Component, computed, inject, input, output, signal } from '@angular/core';
import { formatPlanSize } from '@hedgerow/units';
import {
  MULCH_LABELS,
  type GardenLayoutDto,
  type LayoutWalkwayDto,
  type LayoutBedDto,
  type PropertyAreaDto,
  type SoilTestCreateDto,
  type SoilTestDto,
  type SoilTestOwner,
  type TrayDto,
} from '@hedgerow/shared-types';
import { AreaPanel, type AreaBed } from '@hedgerow/web-planner-ui';
import { AuthApiService } from '@hedgerow/web-shared-data-access';

/** The beds drawn on the plan, each with Open and, for an editor, Edit. */
@Component({
  selector: 'og-layout-beds-list',
  standalone: true,
  template: `
    @if (beds().length) {
      <h3>Beds</h3>
      <ul class="card-list">
        @for (bed of beds(); track bed.id) {
          <li class="row" [class.selected-row]="selectedId() === bed.id">
            <span>
              <strong>{{ bed.name }}</strong>
              @if (bed.mulch && bed.mulch !== 'none') {
                <span class="muted"> · {{ mulchLabels[bed.mulch] }}</span>
              }
              @if (bed.geometry; as geo) {
                <span class="muted">
                  ·
                  {{ formatPlanSize(geo.lengthInches, geo.widthInches, geo.orientation, units()) }}
                </span>
              }
            </span>
            <span class="member-actions">
              <button
                type="button"
                class="btn btn-secondary"
                [attr.aria-label]="'Open bed ' + bed.name"
                (click)="open.emit(bed.id)"
              >
                Open
              </button>
              @if (canEdit()) {
                <button
                  type="button"
                  class="btn btn-secondary"
                  [attr.aria-label]="'Edit bed ' + bed.name"
                  (click)="edit.emit(bed.id)"
                >
                  Edit
                </button>
              }
            </span>
          </li>
        }
      </ul>
    }
  `,
})
export class LayoutBedsList {
  readonly units = inject(AuthApiService).units;
  readonly formatPlanSize = formatPlanSize;
  readonly mulchLabels = MULCH_LABELS;

  beds = input<LayoutBedDto[]>([]);
  selectedId = input<string | null>(null);
  canEdit = input(false);
  open = output<string>();
  edit = output<string>();
}

/** The walkways on the plan, each deletable after a confirm. */
@Component({
  selector: 'og-layout-walkways-list',
  standalone: true,
  template: `
    @if (walkways().length) {
      <h3>Walkways</h3>
      <ul class="card-list">
        @for (walkway of walkways(); track walkway.id) {
          <li class="stack">
            <span
              >{{ walkway.name }} ·
              {{
                formatPlanSize(walkway.lengthInches, walkway.widthInches, undefined, units())
              }}</span
            >
            @if (canEdit()) {
              @if (confirmId() !== walkway.id) {
                <button
                  type="button"
                  class="btn btn-secondary"
                  [attr.aria-label]="'Delete walkway ' + walkway.name"
                  (click)="confirmId.set(walkway.id)"
                >
                  Delete
                </button>
              } @else {
                <p>Permanently delete {{ walkway.name }}?</p>
                <button
                  type="button"
                  class="btn btn-destructive"
                  [attr.aria-label]="'Confirm delete ' + walkway.name"
                  (click)="remove.emit(walkway)"
                  [attr.aria-busy]="deleting() || null"
                  [disabled]="deleting()"
                >
                  Confirm delete
                </button>
                <button type="button" class="btn btn-secondary" (click)="confirmId.set(null)">
                  Cancel
                </button>
              }
            }
          </li>
        }
      </ul>
    }
  `,
})
export class LayoutWalkwaysList {
  readonly units = inject(AuthApiService).units;
  readonly formatPlanSize = formatPlanSize;

  walkways = input<LayoutWalkwayDto[]>([]);
  canEdit = input(false);
  deleting = input(false);
  remove = output<LayoutWalkwayDto>();
  confirmId = signal<string | null>(null);
}

const NO_AREA_BEDS: AreaBed[] = [];

/**
 * The property's areas, each with its beds, trays, and soil test, then the
 * trays in no area.
 */
@Component({
  selector: 'og-layout-areas-list',
  standalone: true,
  imports: [AreaPanel],
  template: `
    @if (areas().length || trays().length) {
      <h3>Areas</h3>
      <ul class="card-list">
        @for (area of areas(); track area.id) {
          <li>
            <og-area-panel
              [area]="area"
              [canEdit]="canEdit()"
              [beds]="areaBeds(area.id)"
              [bedCount]="bedsIn(area.id)"
              [trayCount]="traysIn(area.id)"
              [soilTest]="areaSoilTest(area.id)"
              [saveTest]="saveAreaTest(area.id)"
              [removeTest]="deleteAreaTest(area.id)"
              (rename)="rename.emit({ area, name: $event })"
              (remove)="remove.emit(area)"
            />
          </li>
        }
        @for (tray of trays(); track tray.id) {
          <li>{{ tray.name }}</li>
        }
      </ul>
    }
  `,
})
export class LayoutAreasList {
  areas = input<PropertyAreaDto[]>([]);
  trays = input<TrayDto[]>([]);
  layout = input.required<GardenLayoutDto>();
  canEdit = input(false);
  saveTest = input.required<(owner: SoilTestOwner, test: SoilTestCreateDto) => Promise<boolean>>();
  removeTest = input.required<(owner: SoilTestOwner, test: SoilTestDto) => Promise<boolean>>();
  rename = output<{ area: PropertyAreaDto; name: string }>();
  remove = output<PropertyAreaDto>();

  /** Bound per area once, so the panel's inputs stay stable across renders. */
  private readonly areaSavers = new Map<string, (test: SoilTestCreateDto) => Promise<boolean>>();
  private readonly areaRemovers = new Map<string, (test: SoilTestDto) => Promise<boolean>>();

  /** Each area's beds, what grows in each, and any bed's own soil test. */
  private readonly bedsByArea = computed(() => {
    const byArea = new Map<string, AreaBed[]>();
    const { beds, plantings } = this.layout();
    for (const bed of beds) {
      if (!bed.areaId) continue;
      const plants = [
        ...new Set(plantings.filter((p) => p.bedId === bed.id).map((p) => p.commonName)),
      ];
      const list = byArea.get(bed.areaId) ?? [];
      list.push({ id: bed.id, name: bed.name, plants, soilTest: bed.soilTest ?? null });
      byArea.set(bed.areaId, list);
    }
    return byArea;
  });

  areaBeds(areaId: string): AreaBed[] {
    return this.bedsByArea().get(areaId) ?? NO_AREA_BEDS;
  }

  /** How many beds of the plan are in this area. */
  bedsIn(areaId: string): number {
    return this.layout().beds.filter((bed) => bed.areaId === areaId).length;
  }

  traysIn(areaId: string): number {
    return this.trays().filter((tray) => tray.areaId === areaId).length;
  }

  /** An area's latest soil test. */
  areaSoilTest(areaId: string): SoilTestDto | null {
    return this.layout().areaSoilTests?.find((t) => t.areaId === areaId) ?? null;
  }

  saveAreaTest(areaId: string) {
    let fn = this.areaSavers.get(areaId);
    if (!fn) {
      fn = (test) => this.saveTest()({ areaId }, test);
      this.areaSavers.set(areaId, fn);
    }
    return fn;
  }

  deleteAreaTest(areaId: string) {
    let fn = this.areaRemovers.get(areaId);
    if (!fn) {
      fn = (test) => this.removeTest()({ areaId }, test);
      this.areaRemovers.set(areaId, fn);
    }
    return fn;
  }
}
