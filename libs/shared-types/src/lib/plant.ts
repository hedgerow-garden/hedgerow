import { z } from 'zod';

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

const kcSchema = z.object({ initial: z.number(), mid: z.number(), end: z.number() });

/** Schema for {@link CropCoefficientsDto}. */
export const cropCoefficientsSchema = kcSchema
  .extend({
    /** Typical days in each growth stage, where the dataset has them. */
    stageDays: z
      .object({
        initial: z.number(),
        development: z.number(),
        mid: z.number(),
        late: z.number(),
      })
      .nullable(),
  })
  .meta({ id: 'CropCoefficients', description: 'Crop coefficients (Kc), after FAO-56.' });

/**
 * Crop coefficients (Kc) from the dataset, after FAO-56: the crop uses
 * reference evapotranspiration times Kc, which rises from `initial` to `mid`
 * at full cover and falls to `end` at harvest.
 */
export interface CropCoefficientsDto extends z.infer<typeof cropCoefficientsSchema> {}

/** Schema for {@link RootstockCropCoefficientsDto}. */
export const rootstockCropCoefficientsSchema = z
  .partialRecord(rootstockSchema, kcSchema)
  .meta({ id: 'RootstockCropCoefficients' });

/**
 * A tree's crop coefficients on each rootstock class, where the dataset has
 * them: a dwarf tree in a dense planting draws more water per area than a
 * standard one (#390). A class missing here uses the crop's own.
 */
export type RootstockCropCoefficientsDto = z.infer<typeof rootstockCropCoefficientsSchema>;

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

/** Schema for {@link PlantSummaryDto}. */
export const plantSummarySchema = z
  .object({
    id: z.guid(),
    commonName: z.string(),
    species: z.string(),
    cultivar: z.string().nullable(),
    plantType: plantTypeSchema,
    zoneMin: z.number(),
    zoneMax: z.number(),
    /** Present on list items; catalog admission requires a known value. */
    spacingInches: z.number(),
    /** Null: clients show the crop's icon (by `cropId`) instead. */
    illustrationUrl: z.string().nullable(),
    /** Trees only: spacing by rootstock, which sizes a tree's bed. */
    rootstockSpacingInches: rootstockSpacingSchema.nullable().optional(),
    /** Trees only: the rootstocks sold under a name, by size class. */
    namedRootstocks: z.array(namedRootstockSchema).nullable().optional(),
    /** Trees only: height and years to fruit by rootstock class. */
    rootstockGrowth: rootstockGrowthSchema.nullable().optional(),
    /** Botanical family by its common name, for rotation advice. */
    family: z.string().nullable().optional(),
    /** The dataset crop this entry belongs to; names its icon. Null outside the dataset. */
    cropId: z.string().nullable().optional(),
  })
  .meta({ id: 'PlantSummary', description: 'A catalog plant, as a list shows it.' });

/** A catalog plant, as a list shows it. */
export interface PlantSummaryDto extends z.infer<typeof plantSummarySchema> {}

/** Schema for a page of catalog plants. */
export const plantPageSchema = z
  .object({
    items: z.array(plantSummarySchema),
    page: z.number(),
    pageSize: z.number(),
    totalCount: z.number(),
  })
  .meta({ id: 'PlantPage', description: 'A page of catalog plants.' });

/** A botanical family the catalog names, by its common name. */
export const plantFamilySchema = z
  .string()
  .meta({ id: 'PlantFamily', description: 'A botanical family, by its common name.' });

/** Schema for {@link SowingTemperatureDto}. */
export const sowingTemperatureSchema = z
  .object({
    /** Air temperature range for growth, °C; null where the dataset gives none. */
    minC: z.number().nullable(),
    maxC: z.number().nullable(),
    /** Soil temperature needed to sow, °C. */
    minSoilC: z.number().nullable(),
  })
  .meta({ id: 'SowingTemperature', description: 'Temperatures a crop grows and is sown in.' });

/**
 * Temperatures a crop grows and is sown in, from the dataset. Where there is
 * no frost to anchor windows to, these place them instead.
 *
 * @see ADR 0025
 */
export interface SowingTemperatureDto extends z.infer<typeof sowingTemperatureSchema> {}

/** The soil pH a crop grows best in, from the dataset. */
export const soilPhSchema = z
  .object({ min: z.number(), max: z.number() })
  .meta({ id: 'SoilPh', description: 'The soil pH range a crop grows best in.' });

/** The soil pH a crop grows best in, from the dataset. */
export interface SoilPhDto extends z.infer<typeof soilPhSchema> {}

/** Schema for {@link SeedingDto}. */
export const seedingSchema = z
  .object({
    /** Seeds in a gram; varieties and seed lots differ, so a range. */
    seedsPerGram: z.object({ min: z.number(), max: z.number() }).nullable(),
    /** The US Federal Seed Act minimum germination, in percent (7 CFR 201.31). */
    minGerminationPercent: z.number().int().nullable(),
    /** Years seed stays viable stored cool and dry. */
    viabilityYears: z.number().int().nullable(),
  })
  .meta({ id: 'Seeding', description: "A crop's seed facts from the dataset." });

/** A crop's seed facts from the dataset, for working out how much seed to sow. */
export interface SeedingDto extends z.infer<typeof seedingSchema> {}

/**
 * A plant row's seed facts, from its stored columns.
 *
 * @returns `null` when the row has none of them.
 */
export function seedingFromColumns(row: {
  seedsPerGramMin?: number | null;
  seedsPerGramMax?: number | null;
  minGerminationPercent?: number | null;
  seedViabilityYears?: number | null;
}): SeedingDto | null {
  const min = row.seedsPerGramMin ?? null;
  const max = row.seedsPerGramMax ?? null;
  const seeding: SeedingDto = {
    seedsPerGram: min !== null && max !== null ? { min, max } : null,
    minGerminationPercent: row.minGerminationPercent ?? null,
    viabilityYears: row.seedViabilityYears ?? null,
  };
  return Object.values(seeding).some((v) => v !== null) ? seeding : null;
}

export const companionBenefitSchema = z
  .enum([
    'deters-pests',
    'trap-crop',
    'attracts-beneficials',
    'attracts-pollinators',
    'fixes-nitrogen',
    'support',
    'shade',
    'ground-cover',
    'competes',
    'suppresses-growth',
    'shares-pests',
  ])
  .meta({ id: 'CompanionBenefit' });
export type CompanionBenefit = z.infer<typeof companionBenefitSchema>;

export const companionEvidenceSchema = z
  .enum(['research', 'extension', 'traditional'])
  .meta({ id: 'CompanionEvidence' });
export type CompanionEvidence = z.infer<typeof companionEvidenceSchema>;

/** Schema for {@link CompanionPlaceDto}. */
export const companionPlaceSchema = z
  .object({ where: z.string(), zones: numberRangeSchema.nullable() })
  .meta({ id: 'CompanionPlace', description: "Where a companion pair's evidence comes from." });

/** Where a companion pair's evidence comes from; a greenhouse has no zones. */
export interface CompanionPlaceDto extends z.infer<typeof companionPlaceSchema> {}

/** Schema for {@link CatalogCompanionDto}. */
export const catalogCompanionSchema = z
  .object({
    /** The other crop's dataset id and name. */
    cropId: z.string(),
    name: z.string(),
    kind: z.enum(['helps', 'hinders']),
    benefits: z.array(companionBenefitSchema),
    evidence: companionEvidenceSchema,
    reason: z.string(),
    reference: z.string().nullable(),
    shownIn: z.array(companionPlaceSchema),
  })
  .meta({ id: 'CatalogCompanion', description: 'A companion pair, seen from one crop.' });

/** A companion pair from the dataset, seen from one crop. Advice only. */
export interface CatalogCompanionDto extends z.infer<typeof catalogCompanionSchema> {}

/** Schema for {@link PlantReplacementDto}. */
export const plantReplacementSchema = z
  .object({ id: z.guid(), commonName: z.string(), cultivar: z.string().nullable() })
  .meta({ id: 'PlantReplacement', description: 'The plant to grow instead of a retired one.' });

/** The plant to grow instead of a retired one, so a planting can move to it. */
export interface PlantReplacementDto extends z.infer<typeof plantReplacementSchema> {}

/** Schema for {@link PlantVarietyDto}. */
export const plantVarietySchema = z
  .object({
    id: z.guid(),
    commonName: z.string(),
    cultivar: z.string().nullable(),
    daysToMaturity: z.number().nullable(),
    spacingInches: z.number().nullable(),
  })
  .meta({ id: 'PlantVariety', description: 'Another catalog entry of the same crop.' });

/** A catalog entry of the same crop, with what tells it apart. */
export interface PlantVarietyDto extends z.infer<typeof plantVarietySchema> {}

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

/** Schema for {@link FavoriteListItemDto}. */
export const favoriteListItemSchema = z
  .object({
    favoriteId: z.guid(),
    plant: plantSummarySchema.extend({
      spacingInches: z.number().nullable(),
      status: plantStatusSchema,
    }),
    createdAt: z.string(),
    /** The catalog no longer offers the plant. */
    unavailable: z.boolean(),
  })
  .meta({ id: 'FavoriteListItem', description: 'A favorite plant.' });

/** A favorite plant, and whether the catalog still offers it. */
export interface FavoriteListItemDto extends z.infer<typeof favoriteListItemSchema> {}

/** Schema for a page of favorites. */
export const favoritePageSchema = z
  .object({
    items: z.array(favoriteListItemSchema),
    page: z.number(),
    pageSize: z.number(),
    totalCount: z.number(),
  })
  .meta({ id: 'FavoritePage', description: "A page of the member's favorites." });

export interface FavoriteMutationDto {
  clientMutationId?: string;
}

/** Schema for {@link FavoriteDto}. */
export const favoriteSchema = z
  .object({ favoriteId: z.guid(), plantId: z.guid(), createdAt: z.string() })
  .meta({ id: 'Favorite', description: 'A plant marked as a favorite.' });

/** A plant marked as a favorite. */
export interface FavoriteDto extends z.infer<typeof favoriteSchema> {}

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
