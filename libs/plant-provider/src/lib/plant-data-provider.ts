import type { CatalogPestDto, PlantType } from '@hedgerow/shared-types';
import type {
  CompanionBenefit,
  CompanionEvidence,
  CompanionPlaceDto,
  GrowingGuidanceDto,
  CropCoefficientsDto,
  FrostTolerance,
  NamedRootstockDto,
  RootstockCropCoefficientsDto,
  RootstockGrowthDto,
  RootstockSpacingDto,
  SeedingDto,
  SoilPhDto,
  SowingTemperatureDto,
} from '@hedgerow/shared-types';

export interface ProviderPlant {
  externalId: string;
  /**
   * Catalog key for a source with its own stable ids (the dataset). Without
   * it, records are keyed and merged by species and cultivar.
   */
  varietyKey?: string;
  commonName: string;
  species: string;
  cultivar: string | null;
  plantType: PlantType;
  zoneMin: number | null;
  zoneMax: number | null;
  sunRequirements: string | null;
  waterNeeds: string | null;
  daysToMaturity: number | null;
  spacingInches: number | null;
  waterIntervalDays?: number | null;
  fertilizeIntervalDays?: number | null;
  growingGuidance?: GrowingGuidanceDto | null;
  rootstockSpacingInches?: RootstockSpacingDto | null;
  /** Trees only: rootstocks sold under a name, by size class. */
  namedRootstocks?: NamedRootstockDto[] | null;
  /** Trees only: crop coefficients by rootstock class, where the dataset has them. */
  rootstockCropCoefficients?: RootstockCropCoefficientsDto | null;
  /** Trees only: height and years to fruit by rootstock class, where the dataset has them. */
  rootstockGrowth?: RootstockGrowthDto | null;
  sowingTemperature?: SowingTemperatureDto | null;
  soilPh?: SoilPhDto | null;
  /** Seeds per gram, germination minimum, and viability, where the dataset has them. */
  seeding?: SeedingDto | null;
  cropCoefficients?: CropCoefficientsDto | null;
  /** Botanical family, by its common name ("Cabbage family"). */
  family?: string | null;
  /** The dataset crop a plant or variety belongs to; companion pairs name crops. */
  cropId?: string | null;
  /** How much frost the crop survives, for weather alerts. */
  frostTolerance?: FrostTolerance | null;
  /** Lives for years (asparagus, rhubarb), so its planting outlives a season. */
  perennial?: boolean | null;
  /** Set when the source retired it: no longer offered for new plantings. */
  retirement?: PlantRetirement | null;
}

/** Why a source retired a plant, and the plant to offer instead. */
export interface PlantRetirement {
  /** The source's reason, in a sentence a gardener could read. */
  reason: string;
  /** The replacement's variety key; null if the source names none. */
  replacedByKey: string | null;
}

/** A companion pair between two crops, by dataset crop id. */
export interface ProviderCompanion {
  crops: [string, string];
  kind: 'helps' | 'hinders';
  benefits: CompanionBenefit[];
  evidence: CompanionEvidence;
  reason: string;
  reference: string | null;
  shownIn: CompanionPlaceDto[];
}

/**
 * A pest or disease, with its regional guidance.
 *
 * @see ADR 0045
 */
export type ProviderPest = CatalogPestDto;

/**
 * A source of plant data. Features read sources only through this interface,
 * never a provider's API (principle III).
 */
export interface PlantDataProvider {
  /** Names the source in catalog records and pipeline runs. */
  readonly id: string;
  /**
   * Plants whose name matches the query.
   *
   * @param options - `limit` caps the results; each source has its own default.
   */
  searchByName(query: string, options?: { limit?: number }): Promise<ProviderPlant[]>;
  /**
   * One page of the source's whole catalog, for the pipeline.
   *
   * @param options - `cursor` is the last page's `nextCursor`; a source may
   *   ignore `limit` and return everything in one page.
   * @returns No `nextCursor` on the last page.
   */
  listPage(options?: { cursor?: string; limit?: number }): Promise<{
    items: ProviderPlant[];
    nextCursor?: string;
    /** Records on this page the source could not read and left out. */
    skipped?: number;
  }>;
  /** Companion pairs, for a source that has them (the dataset). */
  companions?(): Promise<ProviderCompanion[]>;
  /** Pests and diseases, for a source that has them (the dataset). */
  pests?(): Promise<ProviderPest[]>;
}
