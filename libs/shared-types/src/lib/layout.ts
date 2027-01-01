import { z } from 'zod';
import { soilTestSchema } from './beds';
import { gardenRoleSchema } from './garden.schemas';
import { areaKindSchema, bedSiteSchema, bedStationSchema, mulchSchema } from './placement';
import {
  namedRootstockSchema,
  plantStatusSchema,
  plantTypeSchema,
  rootstockGrowthSchema,
  rootstockSpacingSchema,
  seedingSchema,
  soilPhSchema,
} from './plant';
import { reminderItemSchema } from './reminders';
import { isoDate, startMethodSchema } from './planting.schemas';

export type { StartMethod } from './planting';

const inch = z.number().int();

/** 90-degree steps only. */
export const bedOrientationSchema = z
  .union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)])
  .meta({ id: 'BedOrientation' });
/** 90-degree steps only. */
export type BedOrientation = z.infer<typeof bedOrientationSchema>;

/** Schema for {@link BedGeometryDto}. */
export const bedGeometrySchema = z
  .object({
    originXInches: inch,
    originYInches: inch,
    lengthInches: inch,
    widthInches: inch,
    orientation: bedOrientationSchema,
  })
  .meta({ id: 'BedGeometry', description: "A bed's place and size on the plan, in inches." });

/** A bed's place and size on the plan, in inches. */
export interface BedGeometryDto extends z.infer<typeof bedGeometrySchema> {}

/** Schema for {@link LayoutBedDto}. */
export const layoutBedSchema = z
  .object({
    id: z.guid(),
    name: z.string(),
    /** Null for a bed not yet drawn on the plan. */
    geometry: bedGeometrySchema.nullable(),
    sun: z.enum(['full', 'part', 'shade']).nullable().optional(),
    site: bedSiteSchema.optional(),
    station: bedStationSchema.nullable().optional(),
    mulch: mulchSchema.optional(),
    /** The typed area the bed belongs to. */
    areaId: z.guid().nullable().optional(),
    /** That area's type, which decides what the bed takes (principle VIII). */
    areaKind: areaKindSchema.optional(),
    /** The bed's own latest soil test; without one, its area's applies. */
    soilTest: soilTestSchema.nullable().optional(),
  })
  .meta({ id: 'LayoutBed', description: 'A bed on the plan.' });

/** A bed on the plan. */
export interface LayoutBedDto extends z.infer<typeof layoutBedSchema> {}

/** Schema for {@link LayoutPlacementDto}. */
export const layoutPlacementSchema = z
  .object({
    plantingId: z.guid(),
    bedId: z.guid(),
    /** Where in the bed, in inches from its corner. */
    xInches: inch,
    yInches: inch,
  })
  .meta({ id: 'LayoutPlacement', description: 'Where a planting sits in its bed.' });

/** Where a planting sits in its bed. */
export interface LayoutPlacementDto extends z.infer<typeof layoutPlacementSchema> {}

/** Schema for {@link LayoutPlantingDto}. */
export const layoutPlantingSchema = z
  .object({
    id: z.guid(),
    plantId: z.guid(),
    commonName: z.string(),
    species: z.string(),
    cultivar: z.string().nullable(),
    plantType: plantTypeSchema,
    status: plantStatusSchema,
    bedId: z.guid().nullable(),
    spacingInches: z.number().nullable(),
    startMethod: startMethodSchema,
    indoorStartedOn: isoDate.nullable(),
    /**
     * The planned sow or planting-out day; drawn as an outline until planted.
     *
     * @see ADR 0040
     */
    plannedOn: isoDate.nullable().optional(),
    /** The day it was really sown or planted out; absent or null while planned. */
    plantedOn: isoDate.nullable().optional(),
    placement: layoutPlacementSchema.nullable(),
    /** A seedling growing in a greenhouse tray; still a waiting transplant until placed. */
    trayId: z.guid().nullable().optional(),
    sunRequirements: z.string().nullable().optional(),
    family: z.string().nullable().optional(),
    /** The dataset crop it belongs to; null outside the dataset. */
    cropId: z.string().nullable().optional(),
    life: z.enum(['annual', 'perennial', 'tree']).optional(),
    spacingFeet: z.number().nullable().optional(),
    /** A tree's rootstock by name: a size class ("Standard") or a named one ("M.9"). */
    rootstock: z.string().nullable().optional(),
    /** Trees only: the crop's spacing on each size class, which sizes its bed. */
    rootstockSpacingInches: rootstockSpacingSchema.nullable().optional(),
    /** Trees only: the crop's rootstocks sold under a name. */
    namedRootstocks: z.array(namedRootstockSchema).nullable().optional(),
    /** Trees only: the crop's coldest USDA hardiness zone, for the rootstock hardiness warning. */
    zoneMin: z.number().nullable().optional(),
    /** Trees only: height and years to fruit by rootstock class. */
    rootstockGrowth: rootstockGrowthSchema.nullable().optional(),
    /** The crop's soil pH range from the dataset, for soil test advice. */
    soilPh: soilPhSchema.nullable().optional(),
    /** The crop's seed facts from the dataset, for the seed a bed needs. */
    seeding: seedingSchema.nullable().optional(),
  })
  .meta({ id: 'LayoutPlanting', description: 'A planting as the plan draws it.' });

/** A planting as the plan draws it. */
export interface LayoutPlantingDto extends z.infer<typeof layoutPlantingSchema> {}

/** What a flag on the plan is about. */
export const layoutFlagKindSchema = z
  .enum([
    'spacing',
    'fit',
    'unavailable',
    'sun',
    'repeat',
    'companion',
    'area',
    'soil',
    'pest',
    'hardiness',
  ])
  .meta({ id: 'LayoutFlagKind' });
/** What a flag on the plan is about. */
export type LayoutFlagKind = z.infer<typeof layoutFlagKindSchema>;

/** Schema for {@link LayoutFlagDto}. */
export const layoutFlagSchema = z
  .object({
    kind: layoutFlagKindSchema,
    plantingIds: z.array(z.guid()),
    /** A blocking flag stops a save (spacing, area); the rest are advice. */
    blocking: z.boolean(),
    message: z.string().optional(),
  })
  .meta({ id: 'LayoutFlag', description: 'A problem or a piece of advice on the plan.' });

/** A problem or a piece of advice on the plan. */
export interface LayoutFlagDto extends z.infer<typeof layoutFlagSchema> {}

/** Schema for {@link LayoutWalkwayDto}. */
export const layoutWalkwaySchema = z
  .object({
    id: z.guid(),
    name: z.string(),
    originXInches: inch,
    originYInches: inch,
    lengthInches: inch,
    widthInches: inch,
  })
  .meta({ id: 'LayoutWalkway', description: 'A path, patio, or shed on the plan.' });

/** A walkway: a path, patio, or shed on the plan, which holds no plants. */
export interface LayoutWalkwayDto extends z.infer<typeof layoutWalkwaySchema> {}

/** Schema for {@link BedPestDto}. */
export const bedPestSchema = z
  .object({
    bedId: z.guid(),
    pestName: z.string(),
    crops: z.array(z.string()),
    seenOn: isoDate,
  })
  .meta({ id: 'BedPest', description: 'A pest seen on a bed last season.' });

/** A pest seen on a bed: the latest day it was seen that season, and the crops it attacks. */
export interface BedPestDto extends z.infer<typeof bedPestSchema> {}

/** Schema for {@link PriorCropDto}. */
export const priorCropSchema = z
  .object({
    bedId: z.guid(),
    plantId: z.guid(),
    commonName: z.string(),
    /** For rotation advice: a crop of the same family in the same bed. */
    family: z.string().nullable().optional(),
  })
  .meta({ id: 'PriorCrop', description: 'A crop a bed grew the season before.' });

/** A crop a bed grew the season before, for rotation advice. */
export interface PriorCropDto extends z.infer<typeof priorCropSchema> {}

/** How one plant affects another. */
export const companionKindSchema = z
  .enum(['helps', 'hinders', 'pollinates'])
  .meta({ id: 'CompanionKind' });
/** How one plant affects another. */
export type CompanionKind = z.infer<typeof companionKindSchema>;

/** Schema for {@link CompanionPairDto}. */
export const companionPairDtoSchema = z
  .object({
    /** A household pair's uuid, or `catalog:` and the two plant ids for a dataset pair. */
    id: z.string(),
    plantId: z.guid(),
    otherPlantId: z.guid(),
    plantName: z.string(),
    otherName: z.string(),
    kind: companionKindSchema,
    reason: z.string(),
  })
  .meta({ id: 'CompanionPair', description: 'A companion pair between two plants planted.' });

/** A companion pair between two plants planted, the household's or the dataset's: advice, never a block. */
export interface CompanionPairDto extends z.infer<typeof companionPairDtoSchema> {}

/** Schema for {@link GardenLayoutDto}. */
export const gardenLayoutSchema = z
  .object({
    gardenId: z.guid(),
    myRole: gardenRoleSchema,
    /**
     * The season this plan shows: the current one or the next.
     *
     * @see ADR 0040
     */
    seasonYear: z.number().int().optional(),
    /** The property's current season; the next one can be planned while it grows. */
    currentSeasonYear: z.number().int().optional(),
    /** The property's USDA hardiness zone, for the rootstock hardiness warning; null if not set. */
    hardinessZone: z.number().nullable().optional(),
    beds: z.array(layoutBedSchema),
    /**
     * The walkways. The field keeps its first name so saved offline drafts and
     * older clients still load; the typed areas are not here.
     */
    areas: z.array(layoutWalkwaySchema),
    plantings: z.array(layoutPlantingSchema),
    flags: z.array(layoutFlagSchema),
    priorCrops: z.array(priorCropSchema).optional(),
    /**
     * Pests seen on each bed the season before, for next season's advice.
     *
     * @see ADR 0051
     */
    pestHistory: z.array(bedPestSchema).optional(),
    pairs: z.array(companionPairDtoSchema).optional(),
    /** Each area's latest soil test. */
    areaSoilTests: z.array(soilTestSchema).optional(),
  })
  .meta({ id: 'GardenLayout', description: "A property's plan for one season." });

/** A property's plan for one season: its beds, walkways, plantings, and advice. */
export interface GardenLayoutDto extends z.infer<typeof gardenLayoutSchema> {}

const walkwaySize = 'Walkway length and width must be at least 1 inch';
const bedSize = 'Bed length and width must be at least 1 inch';

/** Schema for {@link LayoutBedPutDto}. */
export const layoutBedPutSchema = z
  .object({
    id: z.uuid(),
    originXInches: inch,
    originYInches: inch,
    lengthInches: inch.min(1, bedSize),
    widthInches: inch.min(1, bedSize),
    orientation: bedOrientationSchema,
  })
  .meta({ id: 'LayoutBedPut', description: "A bed's place and size, as saved." });

/** A bed's place and size, as saved. */
export interface LayoutBedPutDto extends z.input<typeof layoutBedPutSchema> {}

/** Schema for {@link LayoutWalkwayPutDto}. */
export const layoutWalkwayPutSchema = z
  .object({
    id: z.uuid(),
    name: z
      .string({ error: 'Walkway name is required' })
      .trim()
      .min(1, 'Walkway name is required')
      .max(120, 'Walkway name must be at most 120 characters'),
    originXInches: inch,
    originYInches: inch,
    lengthInches: inch.min(1, walkwaySize),
    widthInches: inch.min(1, walkwaySize),
  })
  .meta({ id: 'LayoutWalkwayPut', description: 'A walkway, as saved.' });

/** A walkway, as saved. */
export interface LayoutWalkwayPutDto extends z.input<typeof layoutWalkwayPutSchema> {}

/** Schema for {@link LayoutPutDto}. */
export const layoutPutSchema = z
  .object({
    beds: z.array(layoutBedPutSchema),
    /** The walkways; see {@link GardenLayoutDto.areas}. */
    areas: z.array(layoutWalkwayPutSchema).default([]),
    placements: z.array(
      z.object({ plantingId: z.uuid(), bedId: z.uuid(), xInches: inch, yInches: inch }),
    ),
  })
  .meta({ id: 'LayoutPut', description: 'Saving the plan: every bed, walkway, and placement.' });

/** Saving the plan: every bed, walkway, and placement. */
export interface LayoutPutDto extends z.input<typeof layoutPutSchema> {}

/** The plan as the service saves it, walkways defaulted. */
export type LayoutPutParsed = z.infer<typeof layoutPutSchema>;

/**
 * `?season=2027`: the season a plan or planting list shows; absent is the current one.
 *
 * @see ADR 0040
 */
export const seasonQuerySchema = z.object({
  season: z.coerce.number().int().min(1900).max(2500).optional(),
});

/** Schema for {@link TransplantListDto}. */
export const transplantListSchema = z
  .object({
    gardenId: z.guid(),
    myRole: gardenRoleSchema,
    plantings: z.array(layoutPlantingSchema),
    indoorReminders: z.array(reminderItemSchema),
  })
  .meta({ id: 'TransplantList', description: 'The transplants waiting for a bed.' });

/** The transplants waiting for a bed, and their indoor reminders. */
export interface TransplantListDto extends z.infer<typeof transplantListSchema> {}
