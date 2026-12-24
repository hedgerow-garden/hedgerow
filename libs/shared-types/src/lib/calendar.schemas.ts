import { z } from 'zod';

/** A crop to add to the calendar. */
export const calendarAddSchema = z
  .object({
    plantId: z.uuid({ error: 'Plant is required' }),
    /** The season to plan it in: the current one (default) or the next. */
    seasonYear: z.number().int().min(1900).max(2500).optional(),
  })
  .meta({ id: 'CalendarAdd', description: 'A crop to add to the calendar.' });

const listQueryProblem = 'Invalid list query';

/** A page of the planting calendar. */
export const calendarListQuerySchema = z
  .object({
    page: z.coerce
      .number(listQueryProblem)
      .int(listQueryProblem)
      .min(1, listQueryProblem)
      .default(1),
    pageSize: z.coerce
      .number(listQueryProblem)
      .int(listQueryProblem)
      .min(1, listQueryProblem)
      .max(200, listQueryProblem)
      .default(100),
  })
  .meta({ id: 'CalendarListQuery', description: 'A page of the planting calendar.' });

export type CalendarAddParsed = z.infer<typeof calendarAddSchema>;
export type CalendarListQueryParsed = z.infer<typeof calendarListQuerySchema>;
