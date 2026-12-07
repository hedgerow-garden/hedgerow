import { z } from 'zod';
import { PEST_SEVERITIES, type PestSeverity } from './pest-sightings';
import { isoDate } from './planting.schemas';

const severity = z.enum(PEST_SEVERITIES as [PestSeverity, ...PestSeverity[]]);
const note = z.string().trim().max(2000).nullable().optional();
const cropId = z
  .string()
  .max(80)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

/**
 * Recording a sighting: the pest is exactly one catalog or property pest.
 *
 * @see ADR 0051
 */
export const pestSightingCreateSchema = z.object({
  bedId: z.uuid(),
  plantingId: z.uuid().nullable().optional(),
  pest: z.object({
    source: z.enum(['catalog', 'property']),
    id: z.string().min(1).max(80),
  }),
  seenOn: isoDate,
  severity,
  note,
});

/** Changing a sighting's day, how bad it was, or its note. */
export const pestSightingPatchSchema = z
  .object({ seenOn: isoDate, severity, note })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, 'Nothing to change');

/** Adding or changing one of the property's own pests: a name and the crops it attacks. */
export const gardenPestSchema = z.object({
  name: z.string().trim().min(1, 'Pest name is required').max(80),
  crops: z.array(cropId).min(1, 'Choose at least one crop it attacks').max(40),
});
