import { z } from 'zod';
import { plantTypeSchema } from './plant';
import { AREA_KINDS } from './placement';
import { isoDate } from './planting.schemas';

export const plantListQuerySchema = z.object({
  q: z.string().optional(),
  zone: z.coerce.number().int().min(1).max(13).optional(),
  plantType: plantTypeSchema.optional(),
  area: z.enum(AREA_KINDS).optional(),
  family: z.string().trim().min(1).max(80).optional(),
  sowNowFor: z.uuid().optional(),
  asOf: isoDate.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const favoriteMutationSchema = z.object({
  clientMutationId: z.string().min(1).max(128).optional(),
});

export type PlantListQueryParsed = z.infer<typeof plantListQuerySchema>;
