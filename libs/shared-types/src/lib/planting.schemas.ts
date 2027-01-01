import { z } from 'zod';
import { isIsoDate } from './dates';

/** A real calendar day as YYYY-MM-DD (2026-02-30 is refused). */
export const isoDate = z
  .string({ error: 'Date must be YYYY-MM-DD' })
  .refine(isIsoDate, 'Date must be YYYY-MM-DD');

const optionalIsoDate = isoDate.nullable().optional();

export const startMethodSchema = z.enum(['direct_seed', 'transplant']);

const listQueryProblem = 'Invalid list query';

/** A page of a property's plantings. */
export const plantingListQuerySchema = z.object({
  page: z.coerce.number(listQueryProblem).int(listQueryProblem).min(1, listQueryProblem).default(1),
  pageSize: z.coerce
    .number(listQueryProblem)
    .int(listQueryProblem)
    .min(1, listQueryProblem)
    .max(500, listQueryProblem)
    .default(200),
});

export const plantingCreateSchema = z
  .object({
    id: z.uuid().optional(),
    plantId: z.uuid({ error: 'Plant is required' }),
    /** The property's own variety of the plant (#308). */
    varietyId: z.uuid().nullable().optional(),
    seasonYear: z.number().int().min(1900).max(2500).optional(),
    startMethod: startMethodSchema.default('direct_seed'),
    indoorStartedOn: optionalIsoDate,
    plannedOn: optionalIsoDate,
    plantedOn: optionalIsoDate,
    harvestedOn: optionalIsoDate,
    bedId: z.uuid().nullable().optional(),
    trayId: z.uuid().nullable().optional(),
    clientMutationId: z.string().min(1).max(128).optional(),
    life: z.enum(['annual', 'perennial', 'tree']).optional(),
    note: z.string().trim().max(2000).nullable().optional(),
    photo: z.string().max(400_000).nullable().optional(),
    plantedYear: z.number().int().min(1900).max(2500).nullable().optional(),
    rootstock: z.string().trim().max(120).nullable().optional(),
    yearsToFruit: z.number().int().min(0).max(100).nullable().optional(),
    spacingFeet: z.number().int().min(1).max(200).nullable().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.startMethod === 'transplant') {
      if (!value.indoorStartedOn) {
        ctx.addIssue({
          code: 'custom',
          message: 'Indoor start date is required for transplants',
          path: ['indoorStartedOn'],
        });
      }
    } else if (value.indoorStartedOn) {
      ctx.addIssue({
        code: 'custom',
        message: 'Direct seed plantings cannot have an indoor start date',
        path: ['indoorStartedOn'],
      });
    }
  })
  .meta({ id: 'PlantingCreate', description: 'A new planting.' });

/**
 * Log a harvest: the day, and optionally its weight in grams and a count.
 *
 * @see ADR 0038
 */
export const harvestLogSchema = z
  .object({
    harvestedOn: isoDate,
    grams: z.number().int().min(0).max(10_000_000).nullable().optional(),
    count: z.number().int().min(0).max(100_000).nullable().optional(),
  })
  .strict()
  .meta({ id: 'HarvestLog', description: 'A harvest to log.' });

/** The most sowings one series adds (half a year, sowing weekly). */
export const MAX_SUCCESSION_SOWINGS = 26;

/** Succession planting: repeat a planting's sowing every N weeks until a date. */
export const plantingRepeatSchema = z
  .object({
    everyWeeks: z
      .number()
      .int()
      .min(1, 'Repeat at least every week')
      .max(12, 'Repeat at most every 12 weeks'),
    until: isoDate,
  })
  .strict()
  .meta({ id: 'PlantingRepeat', description: 'Sow it again every few weeks until a date.' });

const photoField = z
  .string()
  .max(400_000)
  .nullable()
  .optional()
  .refine((value) => value == null || value === '' || value.startsWith('data:image/'), {
    error: 'Photo must be an image',
  });

export const plantingPatchSchema = z
  .object({
    plantId: z.uuid().optional(),
    /** The property's own variety of the plant; null goes back to the plant as the catalog has it. */
    varietyId: z.uuid().nullable().optional(),
    plannedOn: optionalIsoDate,
    plantedOn: optionalIsoDate,
    harvestedOn: optionalIsoDate,
    bedId: z.uuid().nullable().optional(),
    trayId: z.uuid().nullable().optional(),
    clientMutationId: z.string().min(1).max(128).optional(),
    life: z.enum(['annual', 'perennial', 'tree']).optional(),
    note: z.string().trim().max(2000).nullable().optional(),
    photo: photoField,
    plantedYear: z.number().int().min(1900).max(2500).nullable().optional(),
    rootstock: z.string().trim().max(120).nullable().optional(),
    yearsToFruit: z.number().int().min(0).max(100).nullable().optional(),
    spacingFeet: z.number().int().min(1).max(200).nullable().optional(),
  })
  .meta({ id: 'PlantingPatch', description: 'A change to a planting.' });

export const companionPairSchema = z
  .object({
    plantId: z.uuid(),
    otherPlantId: z.uuid(),
    kind: z.enum(['helps', 'hinders', 'pollinates']),
    reason: z.string().trim().min(1).max(280),
  })
  .meta({ id: 'CompanionPairBody', description: 'A companion pair a household adds.' });

export type CompanionPairParsed = z.infer<typeof companionPairSchema>;

export type PlantingCreateParsed = z.infer<typeof plantingCreateSchema>;
export type PlantingPatchParsed = z.infer<typeof plantingPatchSchema>;
export type PlantingListQueryParsed = z.infer<typeof plantingListQuerySchema>;
