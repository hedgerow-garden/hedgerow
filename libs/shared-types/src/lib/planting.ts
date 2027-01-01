import { z } from 'zod';
import { namedBedSchema, propertyAreaSchema, traySchema } from './beds';
import { gardenRoleSchema } from './garden.schemas';
import {
  namedRootstockSchema,
  plantReplacementSchema,
  plantStatusSchema,
  plantTypeSchema,
  rootstockGrowthSchema,
} from './plant';
import {
  harvestLogSchema,
  isoDate,
  plantingCreateSchema,
  plantingPatchSchema,
  startMethodSchema,
} from './planting.schemas';
import { varietyChoiceSchema } from './varieties';

/** Household calendar date `YYYY-MM-DD`, or null when unset. */
export type IsoDate = string;

/** How a planting starts: sown where it grows, or started elsewhere and moved into a bed. */
export type StartMethod = z.infer<typeof startMethodSchema>;

/** Schema for {@link PlantingLife}. */
export const plantingLifeSchema = z
  .enum(['annual', 'perennial', 'tree'])
  .meta({ id: 'PlantingLife' });

/** How long a planting lasts: one season, or across seasons. */
export type PlantingLife = z.infer<typeof plantingLifeSchema>;

/** Schema for {@link HarvestDto}. */
export const harvestSchema = z
  .object({
    harvestedOn: isoDate,
    grams: z.number().nullable(),
    count: z.number().nullable(),
  })
  .meta({ id: 'Harvest', description: "One day's harvest from a planting." });

/**
 * One day's harvest from a planting: a weight in grams, a count, both, or neither.
 *
 * @see ADR 0038
 */
export interface HarvestDto extends z.infer<typeof harvestSchema> {}

/** Schema for {@link PlantingDto}. */
export const plantingSchema = z
  .object({
    id: z.guid(),
    plantId: z.guid(),
    commonName: z.string(),
    species: z.string(),
    /** The property's own variety's name when it has one (#308), else the catalog plant's cultivar. */
    cultivar: z.string().nullable(),
    plantType: plantTypeSchema,
    status: plantStatusSchema,
    /** The property's own variety of the plant; null or absent for the plant as the catalog has it. */
    varietyId: z.guid().nullable().optional(),
    /** What the catalog offers instead of its retired plant; null or absent if nothing. */
    replacement: plantReplacementSchema.nullable().optional(),
    /**
     * The day the household means to sow or plant out.
     *
     * @see ADR 0040
     */
    plannedOn: isoDate.nullable().optional(),
    /** The day it was really sown or planted out; null while it is planned. */
    plantedOn: isoDate.nullable(),
    harvestedOn: isoDate.nullable(),
    bedId: z.guid().nullable(),
    trayId: z.guid().nullable().optional(),
    startMethod: startMethodSchema,
    indoorStartedOn: isoDate.nullable(),
    life: plantingLifeSchema.optional(),
    seasonYear: z.number().int().optional(),
    note: z.string().nullable().optional(),
    photo: z.string().nullable().optional(),
    plantedYear: z.number().int().nullable().optional(),
    /** A tree's rootstock by name: a size class ("Standard") or a named one ("M.9"). */
    rootstock: z.string().nullable().optional(),
    /** Trees only: the crop's rootstocks sold under a name, to pick from. */
    namedRootstocks: z.array(namedRootstockSchema).nullable().optional(),
    /** Trees only: the crop's coldest USDA hardiness zone, for the rootstock hardiness warning. */
    zoneMin: z.number().nullable().optional(),
    /** Trees only: height and years to fruit by rootstock class. */
    rootstockGrowth: rootstockGrowthSchema.nullable().optional(),
    yearsToFruit: z.number().int().nullable().optional(),
    spacingFeet: z.number().nullable().optional(),
    /** Each day something was picked from this planting, oldest first. */
    harvests: z.array(harvestSchema).optional(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .meta({ id: 'Planting', description: 'One plant grown in a property.' });

/** One plant grown in a property, for a season or across seasons. */
export interface PlantingDto extends z.infer<typeof plantingSchema> {}

/** Schema for one harvest in {@link CropHarvestDto}. */
export const plantingHarvestSchema = harvestSchema
  .extend({ plantingId: z.guid(), plantName: z.string() })
  .meta({ id: 'PlantingHarvest', description: 'A harvest, with the planting it came from.' });

/** Schema for {@link CropHarvestDto}. */
export const cropHarvestSchema = z
  .object({
    /** The crop's name (a variety's harvests count toward its crop). */
    name: z.string(),
    grams: z.number(),
    count: z.number(),
    harvests: z.array(plantingHarvestSchema),
  })
  .meta({ id: 'CropHarvest', description: "One crop's harvests in a season." });

/** One crop's harvests in a season, with its totals. */
export interface CropHarvestDto extends z.infer<typeof cropHarvestSchema> {}

/** Schema for {@link HarvestTotalsDto}. */
export const harvestTotalsSchema = z
  .object({
    seasonYear: z.number().int(),
    seasons: z.array(z.number().int()),
    crops: z.array(cropHarvestSchema),
  })
  .meta({ id: 'HarvestTotals', description: "A property's harvests for one season, by crop." });

/** A property's harvests for one season, by crop, and the seasons that have any. */
export interface HarvestTotalsDto extends z.infer<typeof harvestTotalsSchema> {}

/** Schema for {@link PlantingListDto}. */
export const plantingListSchema = z
  .object({
    gardenId: z.guid(),
    myRole: gardenRoleSchema,
    /**
     * The season listed: the current one or the next.
     *
     * @see ADR 0040
     */
    seasonYear: z.number().int().optional(),
    currentSeasonYear: z.number().int().optional(),
    /** The property's USDA hardiness zone, for the rootstock hardiness warning; null if not set. */
    hardinessZone: z.number().nullable().optional(),
    beds: z.array(namedBedSchema),
    plantings: z.array(plantingSchema),
    areas: z.array(propertyAreaSchema).optional(),
    trays: z.array(traySchema).optional(),
    /** The property's own varieties, to pick from for a planting (#308). */
    varieties: z.array(varietyChoiceSchema).optional(),
    page: z.number().int(),
    pageSize: z.number().int(),
    total: z.number().int(),
  })
  .meta({ id: 'PlantingList', description: "A property's plantings for one season." });

/** A property's plantings for one season, with its beds, areas, and trays. */
export interface PlantingListDto extends z.infer<typeof plantingListSchema> {}

/** Schema for {@link PlantingRepeatResultDto}. */
export const plantingRepeatResultSchema = z
  .object({
    list: plantingListSchema,
    added: z.number().int(),
    /** Dates outside the crop's sowing windows here (summer heat for a cool crop). */
    outOfWindow: z.number().int(),
    /** Dates too late to ripen before the first frost. */
    tooLate: z.number().int(),
    /** The last sowing that ripens before the first frost, when it can be worked out. */
    lastSowOn: isoDate.nullable(),
  })
  .meta({ id: 'PlantingRepeatResult', description: 'What a succession series added.' });

/**
 * What a succession series added, and the sowings it left out.
 *
 * @see ADR 0037
 */
export interface PlantingRepeatResultDto extends z.infer<typeof plantingRepeatResultSchema> {}

/** Schema for the last sowing a series could end on. */
export const plantingRepeatPlanSchema = z
  .object({
    /** The last sowing that ripens before the first frost; null when it cannot be worked out. */
    lastSowOn: isoDate.nullable(),
  })
  .meta({ id: 'PlantingRepeatPlan', description: 'The last sowing that ripens before frost.' });

/** A new planting, as a client sends it. */
export interface PlantingCreateDto extends z.input<typeof plantingCreateSchema> {}

/** A change to a planting, as a client sends it. */
export interface PlantingPatchDto extends z.input<typeof plantingPatchSchema> {}

/** A harvest to log, as a client sends it. */
export interface HarvestLogDto extends z.input<typeof harvestLogSchema> {}
