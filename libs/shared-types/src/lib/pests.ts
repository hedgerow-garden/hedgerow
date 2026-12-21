import { z } from 'zod';

/** What kind of pest it is; a disease counts as one. */
export const pestKindSchema = z.enum(['insect', 'mite', 'disease']).meta({ id: 'PestKind' });

/** What kind of pest it is; a disease counts as one. */
export type PestKind = z.infer<typeof pestKindSchema>;

/** The crop stages worth scouting at, so a reminder can be timed from a planting. */
export const scoutStageSchema = z
  .enum(['seedling', 'vegetative', 'flowering', 'fruiting'])
  .meta({ id: 'ScoutStage' });

/** The crop stages worth scouting at, so a reminder can be timed from a planting. */
export type ScoutStage = z.infer<typeof scoutStageSchema>;

/**
 * Schema for {@link PestControlsDto}.
 *
 * @see ADR 0044
 */
export const pestControlsSchema = z
  .object({
    cultural: z.array(z.string()),
    physical: z.array(z.string()),
    biological: z.array(z.string()),
    organic: z.array(z.string()),
    conventional: z.array(z.string()),
  })
  .meta({ id: 'PestControls', description: 'Controls in IPM order, organic before conventional.' });

/**
 * Controls in IPM order. Products allowed in organic growing come before
 * conventional ones, which are shown only on request.
 *
 * @see ADR 0044
 */
export interface PestControlsDto extends z.infer<typeof pestControlsSchema> {}

/** Schema for the USDA hardiness zones a piece of guidance covers. */
export const zoneRangeSchema = z
  .object({ min: z.number(), max: z.number() })
  .meta({ id: 'ZoneRange' });

/** Schema for {@link PestRegionDto}. */
export const pestRegionSchema = z
  .object({
    where: z.string(),
    /** ISO 3166-1 alpha-2. */
    country: z.string(),
    zones: zoneRangeSchema.nullable(),
    when: z.string(),
    threshold: z.string().nullable(),
    controls: pestControlsSchema,
    reference: z.string(),
  })
  .meta({ id: 'PestRegion', description: 'Guidance written for one place.' });

/** Guidance written for one place: its timing, threshold, and products. */
export interface PestRegionDto extends z.infer<typeof pestRegionSchema> {}

/**
 * Schema for {@link CatalogPestDto}.
 *
 * @see ADR 0045
 */
export const catalogPestSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    aliases: z.array(z.string()),
    scientificName: z.string().nullable(),
    kind: pestKindSchema,
    /** Dataset crop ids the guidance names as hosts; not a complete list. */
    crops: z.array(z.string()),
    signs: z.string(),
    scoutStages: z.array(scoutStageSchema),
    /** What works wherever the pest lives; never products. */
    controls: pestControlsSchema,
    /** Countries it lives in, when a distribution reference gives them; null when not known. */
    occursIn: z.array(z.string()).nullable(),
    regions: z.array(pestRegionSchema),
  })
  .meta({ id: 'CatalogPest', description: 'A pest or disease from the dataset.' });

/**
 * A pest or disease from the dataset, as the catalog stores it.
 *
 * @see ADR 0045
 */
export interface CatalogPestDto extends z.infer<typeof catalogPestSchema> {}

/**
 * How the region on a plant page was chosen for the member: from one of
 * their properties' countries, the nearest by zone when no property's
 * country is known, or none when their countries have no guidance.
 */
export const pestRegionMatchSchema = z
  .enum(['country', 'nearest', 'none'])
  .meta({ id: 'PestRegionMatch' });

/** How the region on a plant page was chosen; see {@link pestRegionMatchSchema}. */
export type PestRegionMatch = z.infer<typeof pestRegionMatchSchema>;

/** Schema for {@link PlantPestDto}. */
export const plantPestSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    scientificName: z.string().nullable(),
    kind: pestKindSchema,
    signs: z.string(),
    scoutStages: z.array(scoutStageSchema),
    controls: pestControlsSchema,
    region: pestRegionSchema.nullable(),
    regionMatch: pestRegionMatchSchema,
  })
  .meta({ id: 'PlantPest', description: 'A pest with the guidance chosen for the member.' });

/** A pest on a plant page: what it is, and the guidance chosen for the member. */
export interface PlantPestDto extends z.infer<typeof plantPestSchema> {}
