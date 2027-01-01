import { z } from 'zod';
import { gardenRoleSchema } from './garden.schemas';

/** The longest name a property's own variety takes. */
export const VARIETY_NAME_MAX = 80;
/** The longest note a property's own variety takes. */
export const VARIETY_NOTE_MAX = 500;

/** A variety's name for uniqueness: trimmed, lower case, with runs of spaces as one. */
export function normalizeVarietyName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

const name = z
  .string({ error: 'Name is required' })
  .trim()
  .min(1, 'Name is required')
  .max(VARIETY_NAME_MAX, `A name can be at most ${VARIETY_NAME_MAX} characters`);
const note = z
  .string()
  .trim()
  .max(VARIETY_NOTE_MAX, `A note can be at most ${VARIETY_NOTE_MAX} characters`);
const daysToMaturity = z
  .number({ error: 'Days to maturity must be a number' })
  .int('Days to maturity must be a whole number')
  .min(1, 'Days to maturity must be at least 1')
  .max(730, 'Days to maturity can be at most 730');

/** Schema for {@link GardenVarietyDto}. */
export const gardenVarietySchema = z
  .object({
    id: z.guid(),
    /** The catalog plant it is a variety of. */
    plantId: z.guid(),
    commonName: z.string(),
    /** The catalog plant's own cultivar, when it is a catalog variety; null for a crop. */
    cultivar: z.string().nullable(),
    name: z.string(),
    note: z.string().nullable(),
    /** Days to harvest in place of the plant's; null keeps the plant's. */
    daysToMaturity: z.number().int().nullable(),
  })
  .meta({ id: 'GardenVariety', description: 'A variety a household keeps in its property.' });

/**
 * A variety a household keeps in its property, such as a family heirloom.
 * Its plantings grow by its catalog plant's facts, with its own name and,
 * when given, its own days to maturity.
 *
 * @see ADR 0068
 */
export interface GardenVarietyDto extends z.infer<typeof gardenVarietySchema> {}

/** Schema for {@link GardenVarietiesDto}. */
export const gardenVarietiesSchema = z
  .object({
    /** The member's role, so the page offers changes only to those who may. */
    myRole: gardenRoleSchema,
    varieties: z.array(gardenVarietySchema),
  })
  .meta({ id: 'GardenVarieties', description: "A property's own varieties, A to Z by plant." });

/** A property's own varieties, A to Z by plant, then by name. */
export interface GardenVarietiesDto extends z.infer<typeof gardenVarietiesSchema> {}

/** Schema for {@link GardenVarietyCreateDto}. */
export const gardenVarietyCreateSchema = z
  .object({
    plantId: z.uuid({ error: 'Plant is required' }),
    name,
    note: note.nullable().optional(),
    daysToMaturity: daysToMaturity.nullable().optional(),
  })
  .meta({ id: 'GardenVarietyCreate', description: "Adding a property's own variety." });

/** Adding a property's own variety of a catalog plant. */
export interface GardenVarietyCreateDto extends z.input<typeof gardenVarietyCreateSchema> {}

/** Schema for {@link GardenVarietyPatchDto}; at least one field. */
export const gardenVarietyPatchSchema = z
  .object({
    name,
    note: note.nullable(),
    daysToMaturity: daysToMaturity.nullable(),
  })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, 'Nothing to change')
  .meta({
    id: 'GardenVarietyPatch',
    description: "Changing a variety's name, note, or days to maturity.",
  });

/** Changing a variety's name, note, or days to maturity; `null` clears the last two. */
export interface GardenVarietyPatchDto extends z.input<typeof gardenVarietyPatchSchema> {}

/** Schema for one entry of a plantings list's `varieties`. */
export const varietyChoiceSchema = z
  .object({ id: z.guid(), plantId: z.guid(), name: z.string() })
  .meta({ id: 'VarietyChoice', description: "A property's own variety, to pick for a planting." });

/** A property's own variety, as a planting or seed packet picks it. */
export interface VarietyChoiceDto extends z.infer<typeof varietyChoiceSchema> {}
