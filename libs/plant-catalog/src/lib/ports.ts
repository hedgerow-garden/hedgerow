// What the plant catalog reads, in its own words (ADR 0057). The API passes
// repositories that fit; this library never names one.
import type {
  CatalogCompanionDto,
  CatalogPestDto,
  NamedRootstockDto,
  PlantType,
  RootstockCropCoefficientsDto,
  RootstockGrowthDto,
} from '@hedgerow/shared-types';

/** A catalog plant: the fields the catalog's pages show. */
export interface PlantRecord {
  id: string;
  commonName: string;
  species: string;
  cultivar: string | null;
  plantType: string;
  family: string | null;
  cropId: string | null;
  zoneMin: number;
  zoneMax: number;
  sunRequirements: string | null;
  waterNeeds: string | null;
  daysToMaturity: number | null;
  spacingInches: number | null;
  waterIntervalDays: number | null;
  fertilizeIntervalDays: number | null;
  dwarfSpacingInches: number | null;
  semiDwarfSpacingInches: number | null;
  standardSpacingInches: number | null;
  namedRootstocks: NamedRootstockDto[] | null;
  rootstockCropCoefficients: RootstockCropCoefficientsDto | null;
  rootstockGrowth: RootstockGrowthDto | null;
  growMinC: number | null;
  growMaxC: number | null;
  sowSoilMinC: number | null;
  soilPhMin: number | null;
  soilPhMax: number | null;
  seedsPerGramMin: number | null;
  seedsPerGramMax: number | null;
  minGerminationPercent: number | null;
  seedViabilityYears: number | null;
  kcInitial: number | null;
  kcMid: number | null;
  kcEnd: number | null;
  stageDaysInitial: number | null;
  stageDaysDevelopment: number | null;
  stageDaysMid: number | null;
  stageDaysLate: number | null;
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
  /** active, or deprecated once the catalog retires it. */
  status: string;
  retiredReason: string | null;
  /** The variety key of the plant that replaced a retired one. */
  replacedByKey: string | null;
}

/** A search of the active catalog. Plants without a spacing are left out. */
export interface PlantSearch {
  q?: string;
  zone?: number;
  plantType?: PlantType;
  /** Any of these types (an area's accepts list). */
  plantTypes?: readonly PlantType[];
  family?: string;
  page: number;
  pageSize: number;
}

/** Reads the catalog's plants. */
export interface PlantReader {
  list(search: PlantSearch): Promise<{
    items: PlantRecord[];
    page: number;
    pageSize: number;
    totalCount: number;
  }>;
  /** The plant families in the active catalog, sorted. */
  families(): Promise<string[]>;
  getById(id: string): Promise<PlantRecord | null>;
  /** The active varieties of one crop, the plain crop first. */
  listByCrop(cropId: string): Promise<
    Array<{
      id: string;
      commonName: string;
      cultivar: string | null;
      daysToMaturity: number | null;
      spacingInches: number | null;
    }>
  >;
  /** The active plant with this variety key; `null` when there is none. */
  getReplacement(
    varietyKey: string | null,
  ): Promise<{ id: string; commonName: string; cultivar: string | null } | null>;
}

/** Whether a member marked a plant as a favorite. */
export interface FavoriteChecker {
  isFavorite(userId: string, plantId: string): Promise<boolean>;
}

/** The dataset's companion pairs for some crops. */
export interface CompanionPairReader {
  listForCrops(cropIds: string[]): Promise<Array<CatalogCompanionDto & { fromCropId: string }>>;
}

/** The dataset's pests and diseases for some crops. */
export interface CatalogPestReader {
  listForCrops(cropIds: string[]): Promise<CatalogPestDto[]>;
}
