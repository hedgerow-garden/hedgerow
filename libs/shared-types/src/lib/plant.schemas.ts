import { z } from 'zod';
import { plantTypeSchema } from './plant';
import { AREA_KINDS } from './placement';
import { isoDate } from './planting.schemas';
import { gardenListQuerySchema } from './garden.schemas';

const listQueryProblem = 'Invalid list query';

/** A filter the web app may send empty; empty means no filter. */
const blankAsMissing = <T extends z.ZodType>(schema: T) =>
  z
    .union([z.literal('').transform(() => undefined), schema], { error: listQueryProblem })
    .optional();

/** A page of the catalog, filtered. */
export const plantListQuerySchema = z.object({
  q: z.string(listQueryProblem).optional(),
  zone: blankAsMissing(
    z.coerce
      .number(listQueryProblem)
      .int(listQueryProblem)
      .min(1, listQueryProblem)
      .max(13, listQueryProblem),
  ),
  plantType: blankAsMissing(z.enum(plantTypeSchema.options, listQueryProblem)),
  /** Only plants this area type takes (`AREA_TYPES`). */
  area: blankAsMissing(z.enum(AREA_KINDS, listQueryProblem)),
  /** Botanical family, as the catalog names it. */
  family: blankAsMissing(
    z.string(listQueryProblem).trim().min(1, listQueryProblem).max(80, listQueryProblem),
  ),
  /** A property: only crops whose sowing or planting window there is open this week. */
  sowNowFor: blankAsMissing(z.uuid(listQueryProblem)),
  /** The member's local date (YYYY-MM-DD) that "this week" starts from. */
  asOf: blankAsMissing(isoDate),
  page: z.coerce.number(listQueryProblem).int(listQueryProblem).min(1, listQueryProblem).default(1),
  pageSize: z.coerce
    .number(listQueryProblem)
    .int(listQueryProblem)
    .min(1, listQueryProblem)
    .max(100, listQueryProblem)
    .default(20),
});

const invalidFavorite = 'Invalid favorite request';
export const favoriteMutationSchema = z
  .object(
    {
      clientMutationId: z
        .string(invalidFavorite)
        .min(1, invalidFavorite)
        .max(128, invalidFavorite)
        .optional(),
    },
    { error: invalidFavorite },
  )
  .meta({ id: 'FavoriteMutation', description: 'Marks a plant as a favorite.' })
  // A favorite needs no body; one only names the change for offline replay.
  .optional();

/** A favorite to add, as parsed. */
export type FavoriteMutation = z.infer<typeof favoriteMutationSchema>;

export type PlantListQueryParsed = z.infer<typeof plantListQuerySchema>;

/** A page of the member's favorites: the same page and size as a property list. */
export const favoriteListQuerySchema = gardenListQuerySchema;
