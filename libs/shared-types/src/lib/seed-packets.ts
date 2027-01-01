import { z } from 'zod';
import { gardenRoleSchema } from './garden.schemas';
import { isoDate } from './planting.schemas';

/** The longest note a seed packet takes. */
export const SEED_PACKET_NOTE_MAX = 500;

const packedForYear = z
  .number({ error: 'Year must be a number' })
  .int('Year must be a whole number')
  .min(1900, 'Year must be 1900 or later')
  .max(2500, 'Year must be 2500 or earlier');
const grams = z
  .number({ error: 'Grams must be a number' })
  .min(0, 'Grams cannot be negative')
  .max(100_000, 'Grams can be at most 100,000');
const seeds = z
  .number({ error: 'Seeds must be a number' })
  .int('Seeds must be a whole number')
  .min(0, 'Seeds cannot be negative')
  .max(10_000_000, 'Seeds can be at most 10,000,000');
const note = z
  .string()
  .trim()
  .max(SEED_PACKET_NOTE_MAX, `A note can be at most ${SEED_PACKET_NOTE_MAX} characters`);

/**
 * Whether a packet's seed is still good: `good` through the last season the
 * crop's seed keeps, `old` after it, and `unknown` without a packed-for year
 * or a keeping time from the catalog.
 */
export const seedViabilitySchema = z
  .object({
    status: z.enum(['good', 'old', 'unknown']),
    /** The last season the seed is good for; null when unknown. */
    goodThrough: z.number().int().nullable(),
  })
  .meta({ id: 'SeedViability', description: "Whether a packet's seed is still good." });

/** Whether a packet's seed is still good; see {@link seedViabilitySchema}. */
export interface SeedViabilityDto extends z.infer<typeof seedViabilitySchema> {}

/** Schema for {@link SeedPacketDto}. */
export const seedPacketSchema = z
  .object({
    id: z.guid(),
    plantId: z.guid(),
    /** The property's own variety of the plant (#308); null for the plant as the catalog has it. */
    varietyId: z.guid().nullable(),
    commonName: z.string(),
    /** The property's own variety's name when it has one, else the catalog plant's cultivar. */
    cultivar: z.string().nullable(),
    packedForYear: z.number().int().nullable(),
    grams: z.number().nullable(),
    seeds: z.number().int().nullable(),
    note: z.string().nullable(),
    viability: seedViabilitySchema,
    /** Whether a window to start the plant from seed is open at the property this week. */
    sowThisWeek: z.boolean(),
  })
  .meta({ id: 'SeedPacket', description: 'A packet of seed a household has.' });

/** A packet of one plant's seed a household has, and whether it is still good. */
export interface SeedPacketDto extends z.infer<typeof seedPacketSchema> {}

/** Schema for {@link SeedPacketsDto}. */
export const seedPacketsSchema = z
  .object({
    /** The member's role, so the page offers changes only to those who may. */
    myRole: gardenRoleSchema,
    packets: z.array(seedPacketSchema),
  })
  .meta({ id: 'SeedPackets', description: "A property's seed packets, A to Z." });

/** A property's seed packets, A to Z by plant. */
export interface SeedPacketsDto extends z.infer<typeof seedPacketsSchema> {}

/** Schema for {@link SeedPacketCreateDto}. */
export const seedPacketCreateSchema = z
  .object({
    plantId: z.uuid({ error: 'Plant is required' }),
    varietyId: z.uuid().nullable().optional(),
    packedForYear: packedForYear.nullable().optional(),
    grams: grams.nullable().optional(),
    seeds: seeds.nullable().optional(),
    note: note.nullable().optional(),
  })
  .meta({ id: 'SeedPacketCreate', description: 'Adding a seed packet.' });

/** Adding a seed packet; how much is in it may be left out. */
export interface SeedPacketCreateDto extends z.input<typeof seedPacketCreateSchema> {}

/** Schema for {@link SeedPacketPatchDto}; at least one field. */
export const seedPacketPatchSchema = z
  .object({
    varietyId: z.uuid().nullable(),
    packedForYear: packedForYear.nullable(),
    grams: grams.nullable(),
    seeds: seeds.nullable(),
    note: note.nullable(),
  })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, 'Nothing to change')
  .meta({
    id: 'SeedPacketPatch',
    description: "Changing a seed packet's variety, year, amount, or note.",
  });

/** Changing a seed packet's variety, year, amount, or note; `null` clears one. */
export interface SeedPacketPatchDto extends z.input<typeof seedPacketPatchSchema> {}

/** Schema for the optional `?asOf=` on the seed packets: the member's today. */
export const seedPacketsQuerySchema = z.object({ asOf: isoDate.optional() });
