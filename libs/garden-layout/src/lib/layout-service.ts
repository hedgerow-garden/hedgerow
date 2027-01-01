import {
  AREA_KINDS,
  mulchOrNone,
  rootstockSpacing,
  type AreaKind,
  type BedGeometryDto,
  type BedOrientation,
  type GardenLayoutDto,
  type LayoutBedDto,
  type GardenRole,
  type LayoutWalkwayDto,
  type LayoutPlantingDto,
  type LayoutPutDto,
  type NamedRootstockDto,
  type RootstockGrowthDto,
  type PlantStatus,
  type PlantType,
  type SoilPhDto,
  type StartMethod,
  type Transaction,
  gardenAccess,
  seedingFromColumns,
} from '@hedgerow/shared-types';
import type { MembershipReader } from '@hedgerow/auth';
import { LAYOUT_ERRORS } from './domain-error';
import { assertCompleteGeometry } from './geometry';
import { evaluateLayout } from './evaluate-layout';
import { spacingInchesFor } from './placement-notes';
import type {
  LayoutAreaKinds,
  LayoutWalkwayStore,
  LayoutWalkwayRow,
  LayoutBedReader,
  LayoutBedRow,
  LayoutGardenReader,
  LayoutPlantingReader,
  LayoutPlantingRow,
  LayoutSoilTests,
  LayoutWrites,
  LayoutYears,
} from './ports';

function normalizeWalkwayName(raw: string): { name: string; nameNormalized: string } {
  const name = raw.trim();
  if (!name) throw LAYOUT_ERRORS.walkwayNameRequired();
  if (name.length > 120) throw LAYOUT_ERRORS.walkwayNameTooLong();
  return { name, nameNormalized: name.toLowerCase() };
}

/** What {@link LayoutService} reads and writes through, by name. */
export interface LayoutServiceDeps {
  memberships: MembershipReader;
  // Layout writes go through `transaction` only, so these read.
  plantings: LayoutPlantingReader;
  beds: LayoutBedReader;
  walkways: LayoutWalkwayStore;
  years: LayoutYears;
  soilTests: LayoutSoilTests;
  plantingAreas: LayoutAreaKinds;
  /** A layout save writes beds, placements, and walkways; all of it or none. */
  transaction: Transaction<LayoutWrites>;
  gardens: LayoutGardenReader;
}

/** Every dependency is required and typed as the slice this service uses. */
export class LayoutService {
  constructor(private readonly deps: LayoutServiceDeps) {}

  /**
   * The plan of a season: the current one, or the next, which is planned
   * while this one grows. Beds and walkways are the property's and the same in
   * both; plantings are the season's annuals and every perennial.
   *
   * @param season - The current season when left out.
   * @throws `NOT_FOUND` for a non-member; `VALIDATION_ERROR` for a season
   *   other than the current one or the next.
   * @see ADR 0040
   */
  async get(userId: string, gardenId: string, season?: number): Promise<GardenLayoutDto> {
    const membership = await this.deps.memberships.get(gardenId, userId);
    if (!membership) throw LAYOUT_ERRORS.gardenNotFound();
    const seasons = await this.seasons(gardenId, season);
    return this.snapshot(gardenId, membership.role as GardenRole, seasons);
  }

  async put(
    userId: string,
    gardenId: string,
    dto: LayoutPutDto,
    season?: number,
  ): Promise<GardenLayoutDto> {
    const membership = gardenAccess(
      await this.deps.memberships.get(gardenId, userId),
      'edit',
      LAYOUT_ERRORS.viewerLayout,
    );
    const seasons = await this.seasons(gardenId, season);

    // Only this season's plantings are placed, checked for spacing, or
    // taken off the plan when missing; the other season's are left alone.
    const [bedRows, plantingRows, walkwayRows] = await Promise.all([
      this.deps.beds.listByGarden(gardenId),
      this.deps.plantings.listAllForLayout(gardenId, seasons.query),
      this.deps.walkways.listByGarden(gardenId),
    ]);
    assertKnownIds(dto, bedRows, plantingRows);
    assertWalkways(dto.areas ?? [], walkwayRows);
    const flags = layoutFlagsAfterPut(dto, bedRows, plantingRows);
    if (flags.some((f) => f.blocking)) throw LAYOUT_ERRORS.spacingProblems();
    if (dto.beds.length > 0) {
      const shown = new Set(plantingRows.map((row) => row.id));
      await this.assertOtherSeasonFits(gardenId, { seasons, dto, bedRows, shown });
    }

    await this.deps.transaction(async ({ beds, plantings, walkways }) => {
      await Promise.all(
        bedRows.flatMap((row) => {
          const put = dto.beds.find((b) => b.id === row.id);
          return put ? [beds.setGeometry(gardenId, row.id, put)] : [];
        }),
      );
      await Promise.all(
        plantingRows.map(async (row) => {
          const put = dto.placements.find((p) => p.plantingId === row.id);
          if (put) {
            await plantings.setPlacement(gardenId, row.id, {
              bedId: put.bedId,
              xInches: put.xInches,
              yInches: put.yInches,
            });
            return;
          }
          if (row.layoutXInches === null) return;
          if (row.startMethod === 'transplant') {
            await plantings.clearPlacement(gardenId, row.id);
          } else {
            await plantings.clearLayoutCoords(gardenId, row.id);
          }
        }),
      );

      await Promise.all(
        (dto.areas ?? []).map((walkway) => {
          const names = normalizeWalkwayName(walkway.name);
          return walkways.upsert(gardenId, {
            id: walkway.id,
            name: names.name,
            nameNormalized: names.nameNormalized,
            originXInches: walkway.originXInches,
            originYInches: walkway.originYInches,
            lengthInches: walkway.lengthInches,
            widthInches: walkway.widthInches,
          });
        }),
      );
    });

    return this.snapshot(gardenId, membership.role as GardenRole, seasons);
  }

  /**
   * Beds are shared by both seasons, so a bed resized while planning one must
   * still hold the other season's plants where they are. A planting on both
   * plans (a perennial or tree) is in `shown`, already checked where it is put.
   */
  private async assertOtherSeasonFits(
    gardenId: string,
    put: {
      seasons: { year: number; current: number };
      dto: LayoutPutDto;
      bedRows: LayoutBedRow[];
      shown: Set<string>;
    },
  ) {
    const { seasons, dto, bedRows, shown } = put;
    const other = seasons.year === seasons.current ? seasons.current + 1 : seasons.current;
    const rows = (
      await this.deps.plantings.listAllForLayout(
        gardenId,
        other === seasons.current ? undefined : other,
      )
    ).filter((row) => !shown.has(row.id));
    const asSaved = {
      ...dto,
      placements: rows.flatMap((row) =>
        row.bedId !== null && row.layoutXInches !== null && row.layoutYInches !== null
          ? [
              {
                plantingId: row.id,
                bedId: row.bedId,
                xInches: row.layoutXInches,
                yInches: row.layoutYInches,
              },
            ]
          : [],
      ),
    };
    const flags = layoutFlagsAfterPut(asSaved, bedRows, rows);
    if (flags.some((f) => f.blocking)) throw LAYOUT_ERRORS.otherSeasonOutside(other);
  }

  /**
   * The season asked for and the current one. Only the current season and
   * the next may be planned. `query` is undefined for the current season,
   * so a property that never closed one keeps its earlier years' annuals.
   */
  private async seasons(gardenId: string, season?: number) {
    const current = await this.deps.years.currentYear(gardenId);
    const year = season ?? current;
    if (year !== current && year !== current + 1) throw LAYOUT_ERRORS.seasonOutOfRange();
    return { year, current, query: year === current ? undefined : year };
  }

  async deleteWalkway(userId: string, gardenId: string, walkwayId: string): Promise<void> {
    gardenAccess(
      await this.deps.memberships.get(gardenId, userId),
      'edit',
      LAYOUT_ERRORS.viewerLayout,
    );
    const deleted = await this.deps.walkways.delete(gardenId, walkwayId);
    if (!deleted) throw LAYOUT_ERRORS.walkwayNotFound();
  }

  private async snapshot(
    gardenId: string,
    role: GardenRole,
    seasons: { year: number; current: number; query: number | undefined },
  ): Promise<GardenLayoutDto> {
    const [bedRows, plantingRows, walkwayRows] = await Promise.all([
      this.deps.beds.listByGarden(gardenId),
      this.deps.plantings.listAllForLayout(gardenId, seasons.query),
      this.deps.walkways.listByGarden(gardenId),
    ]);
    const [advice, soilTests, plantingAreaRows, garden] = await Promise.all([
      this.deps.years.layoutAdvice(gardenId, seasons.year),
      this.deps.soilTests.latestByGarden(gardenId),
      this.deps.plantingAreas.listByGarden(gardenId),
      this.deps.gardens.getById(gardenId),
    ]);
    const areaKinds = new Map(plantingAreaRows.map((row) => [row.id, row.kind]));
    const beds = bedRows.map((row): LayoutBedDto => ({
      id: row.id,
      name: row.name,
      geometry: toGeometry(row),
      sun: row.sun === 'full' || row.sun === 'part' || row.sun === 'shade' ? row.sun : null,
      site: row.site === 'raised' ? 'raised' : 'in_ground',
      station: row.station === 'tree' ? 'tree' : row.station === 'berry' ? 'berry' : null,
      mulch: mulchOrNone(row.mulch),
      areaId: row.areaId,
      areaKind: toAreaKind(areaKinds.get(row.areaId)),
      soilTest: soilTests.beds.get(row.id) ?? null,
    }));
    const plantings = plantingRows.map((row) => {
      return {
        id: row.id,
        plantId: row.plantId,
        commonName: row.commonName,
        species: row.species,
        cultivar: row.cultivar,
        plantType: row.plantType as PlantType,
        status: row.status as PlantStatus,
        bedId: row.bedId,
        spacingInches: plantingSpacing(row),
        spacingFeet: row.spacingFeet,
        sunRequirements: row.sunRequirements,
        family: row.family,
        cropId: row.cropId,
        soilPh: soilPhOf(row),
        seeding: seedingFromColumns(row),
        ...treeRootstocks(row),
        life: row.life as 'annual' | 'perennial' | 'tree',
        startMethod: row.startMethod as StartMethod,
        indoorStartedOn: row.indoorStartedOn,
        plannedOn: row.plannedOn,
        plantedOn: row.plantedOn,
        trayId: row.trayId,
        placement:
          row.bedId !== null && row.layoutXInches !== null && row.layoutYInches !== null
            ? {
                plantingId: row.id,
                bedId: row.bedId,
                xInches: row.layoutXInches,
                yInches: row.layoutYInches,
              }
            : null,
      };
    });
    const walkways: LayoutWalkwayDto[] = walkwayRows.map((row) => ({
      id: row.id,
      name: row.name,
      originXInches: row.originXInches,
      originYInches: row.originYInches,
      lengthInches: row.lengthInches,
      widthInches: row.widthInches,
    }));
    return {
      gardenId,
      myRole: role,
      seasonYear: seasons.year,
      currentSeasonYear: seasons.current,
      hardinessZone: garden?.hardinessZone ?? null,
      beds,
      areas: walkways,
      plantings,
      // Stored layout: anything flagged here was saved, so nothing blocks.
      flags: evaluateLayout(beds, plantings, { beds, plantings }),
      priorCrops: advice.prior,
      pestHistory: advice.pests,
      pairs: advice.pairs,
      areaSoilTests: [...soilTests.areas.values()],
    };
  }
}

/** Refuses a put naming a bed or planting this property's season does not have. */
function assertKnownIds(
  dto: LayoutPutDto,
  bedRows: LayoutBedRow[],
  plantingRows: LayoutPlantingRow[],
) {
  const bedIds = new Set(bedRows.map((b) => b.id));
  const plantingIds = new Set(plantingRows.map((p) => p.id));
  for (const bed of dto.beds) {
    if (!bedIds.has(bed.id)) throw LAYOUT_ERRORS.bedNotFound();
    assertCompleteGeometry(bed);
  }
  for (const placement of dto.placements) {
    if (!plantingIds.has(placement.plantingId)) throw LAYOUT_ERRORS.plantingNotFound();
    if (!bedIds.has(placement.bedId)) throw LAYOUT_ERRORS.bedNotFound();
  }
}

/** Refuses two walkways by one name, or one under 1 inch. */
function assertWalkways(put: NonNullable<LayoutPutDto['areas']>, saved: LayoutWalkwayRow[]) {
  const savedIdByName = new Map(saved.map((w) => [w.nameNormalized, w.id]));
  const seenNames = new Map<string, string>();
  // The wire field stays `areas`, so saved drafts and older clients still load.
  for (const walkway of put) {
    const { nameNormalized } = normalizeWalkwayName(walkway.name);
    const takenId = seenNames.get(nameNormalized) ?? savedIdByName.get(nameNormalized);
    if (takenId && takenId !== walkway.id) throw LAYOUT_ERRORS.walkwayNameTaken();
    seenNames.set(nameNormalized, walkway.id);
    if (walkway.lengthInches < 1 || walkway.widthInches < 1) throw LAYOUT_ERRORS.sizeMin();
  }
}

/** Spacing flags for the plan as put, against the plan as saved. */
function layoutFlagsAfterPut(
  dto: LayoutPutDto,
  bedRows: LayoutBedRow[],
  plantingRows: LayoutPlantingRow[],
) {
  const proposedBeds = bedRows.map((row) => {
    const put = dto.beds.find((b) => b.id === row.id);
    return {
      id: row.id,
      name: row.name,
      geometry: put
        ? {
            originXInches: put.originXInches,
            originYInches: put.originYInches,
            lengthInches: put.lengthInches,
            widthInches: put.widthInches,
            orientation: put.orientation,
          }
        : toGeometry(row),
    };
  });
  const proposedPlantings = plantingRows.map((row) => {
    const put = dto.placements.find((p) => p.plantingId === row.id);
    return {
      id: row.id,
      spacingInches: plantingSpacing(row),
      placement: put ? { bedId: put.bedId, xInches: put.xInches, yInches: put.yInches } : null,
    };
  });
  const saved = {
    beds: bedRows.map((row) => ({ id: row.id, geometry: toGeometry(row) })),
    plantings: plantingRows.map((row) => ({
      id: row.id,
      spacingInches: plantingSpacing(row),
      placement:
        row.bedId !== null && row.layoutXInches !== null && row.layoutYInches !== null
          ? { bedId: row.bedId, xInches: row.layoutXInches, yInches: row.layoutYInches }
          : null,
    })),
  };
  return evaluateLayout(proposedBeds, proposedPlantings, saved);
}

/**
 * A planting's spacing for every layout check: a tree's own, in feet, where
 * it has one (its rootstock's), else the crop's from the catalog.
 */
function plantingSpacing(row: { spacingFeet?: number | null; spacingInches: number | null }) {
  return spacingInchesFor(row.spacingFeet, row.spacingInches);
}

/** A tree's rootstock and the crop's rootstocks to choose from; nothing for other plantings. */
function treeRootstocks(row: {
  life?: string | null;
  rootstock?: string | null;
  dwarfSpacingInches?: number | null;
  semiDwarfSpacingInches?: number | null;
  standardSpacingInches?: number | null;
  namedRootstocks?: NamedRootstockDto[] | null;
  zoneMin?: number | null;
  rootstockGrowth?: RootstockGrowthDto | null;
}): Pick<
  LayoutPlantingDto,
  'rootstock' | 'rootstockSpacingInches' | 'namedRootstocks' | 'zoneMin' | 'rootstockGrowth'
> {
  if (row.life !== 'tree') return {};
  return {
    rootstock: row.rootstock ?? null,
    rootstockSpacingInches: rootstockSpacing(row),
    namedRootstocks: row.namedRootstocks ?? null,
    zoneMin: row.zoneMin ?? null,
    rootstockGrowth: row.rootstockGrowth ?? null,
  };
}

function soilPhOf(row: { soilPhMin?: number | null; soilPhMax?: number | null }): SoilPhDto | null {
  return row.soilPhMin != null && row.soilPhMax != null
    ? { min: row.soilPhMin, max: row.soilPhMax }
    : null;
}

function toGeometry(row: {
  originXInches: number | null;
  originYInches: number | null;
  lengthInches: number | null;
  widthInches: number | null;
  orientation: number;
}): BedGeometryDto | null {
  if (
    row.originXInches === null ||
    row.originYInches === null ||
    row.lengthInches === null ||
    row.widthInches === null
  ) {
    return null;
  }
  return {
    originXInches: row.originXInches,
    originYInches: row.originYInches,
    lengthInches: row.lengthInches,
    widthInches: row.widthInches,
    orientation: row.orientation as BedOrientation,
  };
}

/** An area's type as stored; an unknown one counts as a vegetable garden. */
function toAreaKind(kind: string | undefined): AreaKind {
  return (AREA_KINDS as readonly string[]).includes(kind ?? '') ? (kind as AreaKind) : 'vegetable';
}
