import { z } from 'zod';
import type { PlantPestDto } from './pests';

/**
 * Habit first: `cane`, `shrub`, `vine` (a woody perennial vine such as grape),
 * and `tree` are that whatever their use; an herb of any habit is an herb.
 */
export const plantTypeSchema = z
  .enum(['vegetable', 'herb', 'flower', 'fruit', 'cane', 'shrub', 'vine', 'tree'])
  .meta({ id: 'PlantType' });
/** A plant's type, habit first; see {@link plantTypeSchema}. */
export type PlantType = z.infer<typeof plantTypeSchema>;

/** Whether the dataset still lists a plant, or has retired it. */
export const plantStatusSchema = z.enum(['active', 'deprecated']).meta({ id: 'PlantStatus' });
/** Whether the dataset still lists a plant, or has retired it. */
export type PlantStatus = z.infer<typeof plantStatusSchema>;

export const ROOTSTOCKS = ['dwarf', 'semiDwarf', 'standard'] as const;
/** A rootstock size class. */
export const rootstockSchema = z.enum(ROOTSTOCKS).meta({ id: 'Rootstock' });
/** A rootstock size class. */
export type Rootstock = z.infer<typeof rootstockSchema>;
export const ROOTSTOCK_LABELS: Record<Rootstock, string> = {
  dwarf: 'Dwarf',
  semiDwarf: 'Semi-dwarf',
  standard: 'Standard',
};
/** A tree's spacing on each rootstock, in inches; null where the catalog has none. */
export const rootstockSpacingSchema = z
  .record(rootstockSchema, z.number().nullable())
  .meta({ id: 'RootstockSpacing' });
/** A tree's spacing on each rootstock, in inches; null where the catalog has none. */
export type RootstockSpacingDto = z.infer<typeof rootstockSpacingSchema>;

/**
 * The three spacing columns as one value, in inches.
 *
 * @returns Null for a plant with no rootstock spacing at all.
 */
export function rootstockSpacing(row: {
  dwarfSpacingInches?: number | null;
  semiDwarfSpacingInches?: number | null;
  standardSpacingInches?: number | null;
}): RootstockSpacingDto | null {
  const spacing = {
    dwarf: row.dwarfSpacingInches ?? null,
    semiDwarf: row.semiDwarfSpacingInches ?? null,
    standard: row.standardSpacingInches ?? null,
  };
  return Object.values(spacing).some((v) => v !== null) ? spacing : null;
}

/** Whether a tree on a rootstock needs a stake or trellis: not at all, while young, or for life. */
export const rootstockSupportSchema = z
  .enum(['none', 'young', 'always'])
  .meta({ id: 'RootstockSupport' });
/** Whether a tree on a rootstock needs a stake or trellis; see {@link rootstockSupportSchema}. */
export type RootstockSupport = z.infer<typeof rootstockSupportSchema>;

/** Schema for a min to max range of numbers. */
export const numberRangeSchema = z
  .object({ min: z.number(), max: z.number() })
  .meta({ id: 'NumberRange' });

/** Schema for {@link NamedRootstockDto}. */
export const namedRootstockSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    sizeClass: rootstockSchema,
    /** Tree size as a percent of a tree on standard (seedling) rootstock; null if unknown. */
    sizePercent: numberRangeSchema.nullable(),
    /** Its own spacing, where it differs from the class's; null to use the class's. */
    spacingInches: z.number().nullable(),
    /** Null where the dataset doesn't say. */
    support: rootstockSupportSchema.nullable(),
    /** Hardiness, disease, and soil notes in the dataset's words; null if none. */
    notes: z.string().nullable(),
    /**
     * The coldest USDA hardiness zone a tree on it survives; null or absent
     * where the dataset gives none.
     */
    minZone: z.number().nullable().optional(),
  })
  .meta({ id: 'NamedRootstock', description: 'A rootstock sold under a name, from the dataset.' });

/**
 * A rootstock sold under a name (M.9, Bud 9, Gisela 5), from the dataset.
 * It belongs to one of the three size classes, whose spacing it takes unless
 * it has its own. The name is unique within its crop, and a planting records
 * its rootstock by that name.
 *
 * @see ADR 0021
 */
export interface NamedRootstockDto extends z.infer<typeof namedRootstockSchema> {}

/**
 * A tree's rootstock: a size class, and the named rootstock within it when
 * the household picked one. A planting records it by `name`.
 *
 * @see ADR 0021
 */
export interface RootstockChoice {
  sizeClass: Rootstock;
  named: NamedRootstockDto | null;
  /** What the planting records: the named rootstock's name, or the class's label. */
  name: string;
}

/**
 * The rootstock a planting's recorded name stands for: a named rootstock of
 * the crop, else a size class by its label. Names match ignoring case.
 *
 * @param name - The planting's recorded rootstock name.
 * @returns Null for a blank name, or one that is neither, such as one typed
 *   before rootstocks had names.
 * @see ADR 0021
 */
export function rootstockChoice(
  plant: { namedRootstocks?: NamedRootstockDto[] | null },
  name: string | null | undefined,
): RootstockChoice | null {
  const wanted = name?.trim().toLowerCase();
  if (!wanted) return null;
  const named = plant.namedRootstocks?.find((r) => r.name.toLowerCase() === wanted);
  if (named) return { sizeClass: named.sizeClass, named, name: named.name };
  const sizeClass = ROOTSTOCKS.find((r) => ROOTSTOCK_LABELS[r].toLowerCase() === wanted);
  return sizeClass ? { sizeClass, named: null, name: ROOTSTOCK_LABELS[sizeClass] } : null;
}

/** How much frost a crop survives: none, a light frost, or a hard frost. */
export type FrostTolerance = 'tender' | 'half-hardy' | 'hardy';

/**
 * A tree's crop coefficients on each rootstock class, where the dataset has
 * them: a dwarf tree in a dense planting draws more water per area than a
 * standard one (#390). A class missing here uses the crop's own.
 */
export type RootstockCropCoefficientsDto = Partial<
  Record<Rootstock, Omit<CropCoefficientsDto, 'stageDays'>>
>;

/** Schema for {@link RootstockClassGrowthDto}. */
export const rootstockClassGrowthSchema = z
  .object({
    /** Mature height in metres; null where the dataset gives none. */
    heightM: numberRangeSchema.nullable(),
    /** Years from planting to the first crop; null where the dataset gives none. */
    yearsToFruit: numberRangeSchema.nullable(),
  })
  .meta({ id: 'RootstockClassGrowth' });

/** How tall a tree grows on one rootstock class, and how soon it fruits (#397). */
export interface RootstockClassGrowthDto extends z.infer<typeof rootstockClassGrowthSchema> {}

/** A tree's height and years to fruit by rootstock class, where the dataset has them. */
export const rootstockGrowthSchema = z
  .partialRecord(rootstockSchema, rootstockClassGrowthSchema)
  .meta({ id: 'RootstockGrowth' });

/** A tree's height and years to fruit by rootstock class, where the dataset has them. */
export type RootstockGrowthDto = z.infer<typeof rootstockGrowthSchema>;

/**
 * A planting's crop coefficients: its rootstock class's where the catalog
 * gives them, else the crop's own. The growth stages are always the crop's.
 *
 * @param rootstock - The planting's recorded rootstock name; see {@link rootstockChoice}.
 * @returns Null where neither the rootstock class nor the crop has any.
 */
export function rootstockCropCoefficients(
  plant: {
    cropCoefficients: CropCoefficientsDto | null;
    rootstockCropCoefficients?: RootstockCropCoefficientsDto | null;
    namedRootstocks?: NamedRootstockDto[] | null;
  },
  rootstock: string | null | undefined,
): CropCoefficientsDto | null {
  const sizeClass = rootstockChoice(plant, rootstock)?.sizeClass;
  const byClass = sizeClass ? plant.rootstockCropCoefficients?.[sizeClass] : undefined;
  if (!byClass) return plant.cropCoefficients;
  return { ...byClass, stageDays: plant.cropCoefficients?.stageDays ?? null };
}

export interface PlantSummaryDto {
  id: string;
  commonName: string;
  species: string;
  cultivar: string | null;
  plantType: PlantType;
  zoneMin: number;
  zoneMax: number;
  /** Present on list items; catalog admission requires a known value. */
  spacingInches: number;
  /** Null: clients show the crop's icon (by `cropId`) instead. */
  illustrationUrl: string | null;
  /** Trees only: spacing by rootstock, which sizes a tree's bed. */
  rootstockSpacingInches?: RootstockSpacingDto | null;
  /** Trees only: the rootstocks sold under a name, by size class. */
  namedRootstocks?: NamedRootstockDto[] | null;
  /** Trees only: height and years to fruit by rootstock class. */
  rootstockGrowth?: RootstockGrowthDto | null;
  /** Botanical family by its common name, for rotation advice. */
  family?: string | null;
  /** The dataset crop this entry belongs to; names its icon. Null outside the dataset. */
  cropId?: string | null;
}

/**
 * Temperatures a crop grows and is sown in, from the dataset. Where there is
 * no frost to anchor windows to, these place them instead.
 *
 * @see ADR 0025
 */
export interface SowingTemperatureDto {
  /** Air temperature range for growth, °C; null where the dataset gives none. */
  minC: number | null;
  maxC: number | null;
  /** Soil temperature needed to sow, °C. */
  minSoilC: number | null;
}

/** The soil pH a crop grows best in, from the dataset. */
export const soilPhSchema = z
  .object({ min: z.number(), max: z.number() })
  .meta({ id: 'SoilPh', description: 'The soil pH range a crop grows best in.' });

/** The soil pH a crop grows best in, from the dataset. */
export interface SoilPhDto extends z.infer<typeof soilPhSchema> {}

/**
 * Crop coefficients (Kc) from the dataset, after FAO-56: the crop uses
 * reference evapotranspiration times Kc, which rises from `initial` to `mid`
 * at full cover and falls to `end` at harvest.
 */
export interface CropCoefficientsDto {
  initial: number;
  mid: number;
  end: number;
  /** Typical days in each growth stage, where the dataset has them. */
  stageDays: { initial: number; development: number; mid: number; late: number } | null;
}

export type CompanionBenefit =
  | 'deters-pests'
  | 'trap-crop'
  | 'attracts-beneficials'
  | 'attracts-pollinators'
  | 'fixes-nitrogen'
  | 'support'
  | 'shade'
  | 'ground-cover'
  | 'competes'
  | 'suppresses-growth'
  | 'shares-pests';

export type CompanionEvidence = 'research' | 'extension' | 'traditional';

/** Where a companion pair's evidence comes from; a greenhouse has no zones. */
export interface CompanionPlaceDto {
  where: string;
  zones: { min: number; max: number } | null;
}

/** A companion pair from the dataset, seen from one crop. Advice only. */
export interface CatalogCompanionDto {
  /** The other crop's dataset id and name. */
  cropId: string;
  name: string;
  kind: 'helps' | 'hinders';
  benefits: CompanionBenefit[];
  evidence: CompanionEvidence;
  reason: string;
  reference: string | null;
  shownIn: CompanionPlaceDto[];
}

export interface PlantDetailDto extends Omit<PlantSummaryDto, 'spacingInches'> {
  sunRequirements: string | null;
  waterNeeds: string | null;
  daysToMaturity: number | null;
  spacingInches: number | null;
  waterIntervalDays: number | null;
  fertilizeIntervalDays: number | null;
  status: PlantStatus;
  /** Why the dataset retired it, in its words; null if it is not retired there. */
  retiredReason: string | null;
  /** What the dataset offers instead of a retired plant; null if nothing, or if that is retired too. */
  replacement: PlantReplacementDto | null;
  isFavorite: boolean;
  growingGuidance: import('./calendar').GrowingGuidanceDto;
  sowingTemperature: SowingTemperatureDto | null;
  soilPh: SoilPhDto | null;
  cropCoefficients: CropCoefficientsDto | null;
  /** Trees only: crop coefficients by rootstock class, where the dataset has them. */
  rootstockCropCoefficients: RootstockCropCoefficientsDto | null;
  /** Trees only: height and years to fruit by rootstock class, where the dataset has them. */
  rootstockGrowth: RootstockGrowthDto | null;
  /**
   * Companion pairs for this plant's crop, those shown nearest the member's
   * properties first (by USDA hardiness zone).
   */
  companions: CatalogCompanionDto[];
  /** The zones of the member's properties the order was ranked for. */
  companionZones: number[];
  /** Pests and diseases of this crop, by name, with guidance for the member's properties. */
  pests: PlantPestDto[];
  /** The other catalog entries of the same crop (the crop itself and its varieties), A to Z. */
  varieties: PlantVarietyDto[];
}

/** Schema for {@link PlantReplacementDto}. */
export const plantReplacementSchema = z
  .object({ id: z.guid(), commonName: z.string(), cultivar: z.string().nullable() })
  .meta({ id: 'PlantReplacement', description: 'The plant to grow instead of a retired one.' });

/** The plant to grow instead of a retired one, so a planting can move to it. */
export interface PlantReplacementDto extends z.infer<typeof plantReplacementSchema> {}

/** A catalog entry of the same crop, with what tells it apart. */
export interface PlantVarietyDto {
  id: string;
  commonName: string;
  cultivar: string | null;
  daysToMaturity: number | null;
  spacingInches: number | null;
}

export interface PageDto<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalCount: number;
}

export interface PlantListQueryDto {
  q?: string;
  zone?: number;
  plantType?: PlantType;
  /** Only plants this area type takes (`AREA_TYPES`), so a page is not filled with ones it refuses. */
  area?: import('./placement').AreaKind;
  /** Botanical family, as the catalog names it. */
  family?: string;
  /** A property: only crops whose sowing or planting window there is open this week. */
  sowNowFor?: string;
  /** The member's local date (YYYY-MM-DD) that "this week" starts from. */
  asOf?: string;
  page?: number;
  pageSize?: number;
}

export interface FavoriteListItemDto {
  favoriteId: string;
  plant: Omit<PlantSummaryDto, 'spacingInches'> & {
    spacingInches: number | null;
    status: PlantStatus;
  };
  createdAt: string;
  unavailable: boolean;
}

export interface FavoriteMutationDto {
  clientMutationId?: string;
}

export interface FavoriteDto {
  favoriteId: string;
  plantId: string;
  createdAt: string;
}

export interface ApiErrorDto {
  error: {
    code: 'UNAUTHORIZED' | 'FORBIDDEN' | 'NOT_FOUND' | 'VALIDATION_ERROR' | 'CONFLICT' | 'INTERNAL';
    message: string;
  };
}

/** Every plant type, in the catalog's order. */
export const PLANT_TYPES: readonly PlantType[] = plantTypeSchema.options;

/**
 * How a plant is named to people: a dataset crop and its varieties share a
 * common name ("Tomato"), so a variety carries its name ("Tomato (Cherry)").
 */
export function plantName(plant: { commonName: string; cultivar: string | null }): string {
  return plant.cultivar ? `${plant.commonName} (${plant.cultivar})` : plant.commonName;
}

/**
 * A planting's name: its plant's, marked when the catalog no longer offers
 * that plant, so the household knows not to look for it there.
 */
export function plantingName(planting: {
  commonName: string;
  cultivar: string | null;
  status: PlantStatus;
}): string {
  const name = plantName(planting);
  return planting.status === 'active' ? name : `${name} (no longer offered)`;
}
