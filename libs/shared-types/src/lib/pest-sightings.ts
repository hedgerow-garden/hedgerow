import { z } from 'zod';
import { isoDate } from './planting.schemas';

/**
 * How bad a pest sighting was: words a gardener picks at a glance.
 *
 * @see ADR 0051
 */
export const pestSeveritySchema = z
  .enum(['few', 'spreading', 'damaging'])
  .meta({ id: 'PestSeverity' });

/**
 * How bad a pest sighting was: words a gardener picks at a glance.
 *
 * @see ADR 0051
 */
export type PestSeverity = z.infer<typeof pestSeveritySchema>;

/** The severities, mildest first. */
export const PEST_SEVERITIES: readonly PestSeverity[] = pestSeveritySchema.options;

/** Where a sighting's pest comes from: the shared catalog, or the property's own pests. */
export const pestSourceSchema = z.enum(['catalog', 'property']).meta({ id: 'PestSource' });

/** Where a sighting's pest comes from: the shared catalog, or the property's own pests. */
export type PestSource = z.infer<typeof pestSourceSchema>;

/** Schema for {@link PestLookupItemDto}. */
export const pestLookupItemSchema = z
  .object({
    /** A catalog pest id (`flea-beetles`) or a property pest's uuid, by `source`. */
    id: z.string(),
    source: pestSourceSchema,
    name: z.string(),
    /** Other names to search by; always empty for a property's own pest. */
    aliases: z.array(z.string()),
    /** Crop ids the pest attacks. */
    crops: z.array(z.string()),
    /** Whether it attacks a crop growing in the bed asked about; the lookup lists these first. */
    attacksBed: z.boolean(),
  })
  .meta({ id: 'PestLookupItem', description: 'A pest the sighting lookup offers.' });

/** A pest the sighting lookup offers. */
export interface PestLookupItemDto extends z.infer<typeof pestLookupItemSchema> {}

/**
 * Schema for {@link GardenPestDto}.
 *
 * @see ADR 0051
 */
export const gardenPestSchema = z
  .object({
    id: z.guid(),
    name: z.string(),
    crops: z.array(z.string()),
    /** How many sightings name it; one with any cannot be deleted. */
    sightings: z.number().int(),
  })
  .meta({ id: 'GardenPest', description: "One of a property's own pests." });

/**
 * One of a property's own pests, for anything the shared catalog lacks.
 *
 * @see ADR 0051
 */
export interface GardenPestDto extends z.infer<typeof gardenPestSchema> {}

/** Schema for the pest a sighting names, as {@link PestSightingDto} gives it. */
export const sightingPestSchema = z
  .object({
    source: pestSourceSchema,
    id: z.string(),
    /** The pest's name, or the catalog id when a later catalog dropped the pest. */
    name: z.string(),
  })
  .meta({ id: 'SightingPest' });

/**
 * Schema for {@link PestSightingDto}.
 *
 * @see ADR 0051
 */
export const pestSightingSchema = z
  .object({
    id: z.guid(),
    bedId: z.guid(),
    bedName: z.string(),
    plantingId: z.guid().nullable(),
    pest: sightingPestSchema,
    seenOn: isoDate,
    severity: pestSeveritySchema,
    note: z.string().nullable(),
    /** The display name or email of who recorded it; null once that account is deleted. */
    recordedBy: z.string().nullable(),
  })
  .meta({ id: 'PestSighting', description: 'A pest seen on a bed on a day.' });

/**
 * A pest seen on a bed on a day.
 *
 * @see ADR 0051
 */
export interface PestSightingDto extends z.infer<typeof pestSightingSchema> {}

const note = z.string().trim().max(2000).nullable().optional();
const cropId = z
  .string()
  .max(80)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

/** Schema for the pest a new sighting names: exactly one catalog or property pest. */
export const sightingPestRefSchema = z
  .object({
    source: pestSourceSchema,
    id: z.string().min(1).max(80),
  })
  .meta({ id: 'SightingPestRef' });

/**
 * Schema for {@link PestSightingCreateDto}.
 *
 * @see ADR 0051
 */
export const pestSightingCreateSchema = z
  .object({
    bedId: z.uuid(),
    plantingId: z.uuid().nullable().optional(),
    pest: sightingPestRefSchema,
    seenOn: isoDate,
    severity: pestSeveritySchema,
    note,
  })
  .meta({ id: 'PestSightingCreate', description: 'Recording a sighting.' });

/**
 * Recording a sighting: the pest is exactly one catalog or property pest.
 *
 * @see ADR 0051
 */
export interface PestSightingCreateDto extends z.input<typeof pestSightingCreateSchema> {}

/** Schema for {@link PestSightingPatchDto}; at least one field. */
export const pestSightingPatchSchema = z
  .object({ seenOn: isoDate, severity: pestSeveritySchema, note })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, 'Nothing to change')
  .meta({ id: 'PestSightingPatch', description: "Changing a sighting's day, severity, or note." });

/** Changing a sighting's day, how bad it was, or its note. */
export interface PestSightingPatchDto extends z.input<typeof pestSightingPatchSchema> {}

/** Schema for {@link GardenPestInputDto}. */
export const gardenPestInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Pest name is required').max(80),
    /** Crop ids it attacks; at least one. */
    crops: z.array(cropId).min(1, 'Choose at least one crop it attacks').max(40),
  })
  .meta({
    id: 'GardenPestInput',
    description: "Adding or changing one of the property's own pests.",
  });

/** Adding or changing one of a property's own pests: a name and the crops it attacks. */
export interface GardenPestInputDto extends z.input<typeof gardenPestInputSchema> {}
