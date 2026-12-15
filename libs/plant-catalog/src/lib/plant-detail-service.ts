import type {
  CatalogCompanionRepository,
  CatalogPestRepository,
  FavoriteRepository,
  PlantRepository,
} from '@hedgerow/plant-catalog-data';
import type {
  CropCoefficientsDto,
  FrostRelativeWeeksDto,
  GrowingGuidanceDto,
  PlantDetailDto,
  PlantStatus,
  PlantType,
} from '@hedgerow/shared-types';
import { rootstockSpacing } from '@hedgerow/shared-types';
import { pestsForPlaces, type MemberPlace } from './pest-guidance';
import { rankCompanions } from './rank-companions';

/**
 * A plant's page for a member: its facts, varieties, companions ranked for
 * their properties' zones, and pests with guidance for their properties'
 * places.
 */
export class PlantDetailService {
  constructor(
    private readonly plants: PlantRepository,
    private readonly favorites: FavoriteRepository,
    private readonly companions: {
      pairs: Pick<CatalogCompanionRepository, 'listForCrops'>;
      /** Hardiness zones of the member's properties, to rank pairs by. */
      zonesForUser(userId: string): Promise<number[]>;
    },
    private readonly pests: {
      catalog: Pick<CatalogPestRepository, 'listForCrops'>;
      /** Country and zone of each of the member's properties, to choose guidance by. */
      placesForUser(userId: string): Promise<MemberPlace[]>;
    },
  ) {}

  async getById(plantId: string, userId: string): Promise<PlantDetailDto | null> {
    const row = await this.plants.getById(plantId);
    if (!row) return null;
    const isFavorite = await this.favorites.isFavorite(userId, plantId);
    const cropId = row.cropId ?? null;
    const [{ companions, companionZones }, sameCrop, pests, replacement] = await Promise.all([
      this.companionsFor(cropId, userId),
      cropId ? this.plants.listByCrop(cropId) : [],
      this.pestsFor(cropId, userId),
      row.status === 'deprecated' ? this.plants.getReplacement(row.replacedByKey) : null,
    ]);
    return {
      id: row.id,
      commonName: row.commonName,
      species: row.species,
      cultivar: row.cultivar,
      plantType: row.plantType as PlantType,
      family: row.family ?? null,
      cropId: row.cropId ?? null,
      zoneMin: row.zoneMin,
      zoneMax: row.zoneMax,
      sunRequirements: row.sunRequirements,
      waterNeeds: row.waterNeeds,
      daysToMaturity: row.daysToMaturity,
      spacingInches: row.spacingInches,
      waterIntervalDays: row.waterIntervalDays,
      fertilizeIntervalDays: row.fertilizeIntervalDays,
      status: row.status as PlantStatus,
      retiredReason: row.retiredReason ?? null,
      replacement,
      isFavorite,
      illustrationUrl: null,
      growingGuidance: growingGuidanceFromRow(row),
      sowingTemperature:
        (row.growMinC != null && row.growMaxC != null) || row.sowSoilMinC != null
          ? { minC: row.growMinC, maxC: row.growMaxC, minSoilC: row.sowSoilMinC }
          : null,
      soilPh:
        row.soilPhMin != null && row.soilPhMax != null
          ? { min: row.soilPhMin, max: row.soilPhMax }
          : null,
      cropCoefficients: cropCoefficientsFromRow(row),
      rootstockSpacingInches: rootstockSpacing(row),
      rootstockCropCoefficients: row.rootstockCropCoefficients ?? null,
      rootstockGrowth: row.rootstockGrowth ?? null,
      companions,
      companionZones,
      pests,
      varieties: sameCrop.filter((v) => v.id !== row.id),
    };
  }

  private async pestsFor(cropId: string | null, userId: string) {
    if (!cropId) return [];
    const [pests, places] = await Promise.all([
      this.pests.catalog.listForCrops([cropId]),
      this.pests.placesForUser(userId),
    ]);
    return pestsForPlaces(pests, places);
  }

  private async companionsFor(cropId: string | null, userId: string) {
    if (!cropId) return { companions: [], companionZones: [] };
    const [rows, zones] = await Promise.all([
      this.companions.pairs.listForCrops([cropId]),
      this.companions.zonesForUser(userId),
    ]);
    const companions = rankCompanions(
      rows.map(({ fromCropId: _from, ...pair }) => pair),
      zones,
    );
    return { companions, companionZones: [...zones].sort((a, b) => a - b) };
  }
}

function cropCoefficientsFromRow(row: {
  kcInitial: number | null;
  kcMid: number | null;
  kcEnd: number | null;
  stageDaysInitial: number | null;
  stageDaysDevelopment: number | null;
  stageDaysMid: number | null;
  stageDaysLate: number | null;
}): CropCoefficientsDto | null {
  if (row.kcInitial == null || row.kcMid == null || row.kcEnd == null) return null;
  const { stageDaysInitial: i, stageDaysDevelopment: d, stageDaysMid: m, stageDaysLate: l } = row;
  return {
    initial: row.kcInitial,
    mid: row.kcMid,
    end: row.kcEnd,
    stageDays:
      i != null && d != null && m != null && l != null
        ? { initial: i, development: d, mid: m, late: l }
        : null,
  };
}

/**
 * A plant row's sowing windows, in weeks from frost.
 *
 * @returns Each window; `null` for one the row has no frost anchor for.
 */
export function growingGuidanceFromRow(row: {
  indoorFrostAnchor: string | null;
  indoorWeeksEarliest: number | null;
  indoorWeeksLatest: number | null;
  sowFrostAnchor: string | null;
  sowWeeksEarliest: number | null;
  sowWeeksLatest: number | null;
  transplantFrostAnchor: string | null;
  transplantWeeksEarliest: number | null;
  transplantWeeksLatest: number | null;
  fallSowWeeksEarliest: number | null;
  fallSowWeeksLatest: number | null;
}): GrowingGuidanceDto {
  return {
    indoorStart: triplet(row.indoorFrostAnchor, row.indoorWeeksEarliest, row.indoorWeeksLatest),
    outdoorSow: triplet(row.sowFrostAnchor, row.sowWeeksEarliest, row.sowWeeksLatest),
    transplant: triplet(
      row.transplantFrostAnchor,
      row.transplantWeeksEarliest,
      row.transplantWeeksLatest,
    ),
    fallSow: triplet('first', row.fallSowWeeksEarliest, row.fallSowWeeksLatest),
  };
}

function triplet(
  anchor: string | null,
  earliest: number | null,
  latest: number | null,
): FrostRelativeWeeksDto | null {
  if (anchor !== 'last' && anchor !== 'first') return null;
  if (earliest == null || latest == null) return null;
  return { frostAnchor: anchor, weeksEarliest: earliest, weeksLatest: latest };
}
