import { z } from 'zod';
import { gardenRoleSchema, monthDaySchema } from './garden.schemas';
import { plantStatusSchema, plantTypeSchema } from './plant';
import { calendarAddSchema } from './calendar.schemas';

/** Schema for {@link FrostAnchor}. */
export const frostAnchorSchema = z.enum(['last', 'first']).meta({ id: 'FrostAnchor' });

/** The frost a window counts from: the last in spring or the first in fall. */
export type FrostAnchor = z.infer<typeof frostAnchorSchema>;

/** Schema for {@link SeasonalWindowDto}. */
export const seasonalWindowSchema = z
  .object({ earliest: monthDaySchema, latest: monthDaySchema, wrapsYear: z.boolean() })
  .meta({ id: 'SeasonalWindow', description: 'A window of the year, by day.' });

/** A window of the year, by day; it may wrap past New Year. */
export interface SeasonalWindowDto extends z.infer<typeof seasonalWindowSchema> {}

/** Schema for {@link FrostRelativeWeeksDto}. */
export const frostRelativeWeeksSchema = z
  .object({
    frostAnchor: frostAnchorSchema,
    weeksEarliest: z.number(),
    weeksLatest: z.number(),
    /**
     * The coldest USDA hardiness zone where the sowing works, for a fall sowing
     * whose plants must live through the winter. Absent where any zone will do.
     */
    minZone: z.number().optional(),
  })
  .meta({ id: 'FrostRelativeWeeks', description: 'A window in weeks from a frost.' });

/** A window in weeks from the last or first frost. */
export interface FrostRelativeWeeksDto extends z.infer<typeof frostRelativeWeeksSchema> {}

/** Schema for {@link GrowingGuidanceDto}. */
export const growingGuidanceSchema = z
  .object({
    indoorStart: frostRelativeWeeksSchema.nullable(),
    outdoorSow: frostRelativeWeeksSchema.nullable(),
    transplant: frostRelativeWeeksSchema.nullable(),
    /** A second outdoor sowing for a fall crop, counted from the first frost. */
    fallSow: frostRelativeWeeksSchema.nullable(),
  })
  .meta({ id: 'GrowingGuidance', description: "A crop's windows in weeks from frost." });

/** A crop's sowing and planting windows in weeks from frost. */
export interface GrowingGuidanceDto extends z.infer<typeof growingGuidanceSchema> {}

/** Schema for {@link CalendarWindowsDto}. */
export const calendarWindowsSchema = z
  .object({
    indoorStart: seasonalWindowSchema.nullable(),
    outdoorSow: seasonalWindowSchema.nullable(),
    transplant: seasonalWindowSchema.nullable(),
    fallSow: seasonalWindowSchema.nullable(),
    harvest: seasonalWindowSchema.nullable(),
  })
  .meta({ id: 'CalendarWindows', description: "A crop's windows at a property, by day." });

/** A crop's windows at a property, by day. */
export interface CalendarWindowsDto extends z.infer<typeof calendarWindowsSchema> {}

/** Schema for {@link CalendarEntryDto}. */
export const calendarEntrySchema = z
  .object({
    plantId: z.guid(),
    commonName: z.string(),
    species: z.string(),
    cultivar: z.string().nullable(),
    plantType: plantTypeSchema,
    status: plantStatusSchema,
    zoneMin: z.number(),
    zoneMax: z.number(),
    zoneMismatch: z.boolean().nullable(),
    windows: calendarWindowsSchema,
    /**
     * Has a planned planting this season: not in the ground yet.
     *
     * @see ADR 0040
     */
    planned: z.boolean(),
    /** Has a planting in the ground this season. */
    planted: z.boolean(),
  })
  .meta({ id: 'CalendarEntry', description: 'A crop on the planting calendar.' });

/** A crop on the planting calendar, with its windows here. */
export interface CalendarEntryDto extends z.infer<typeof calendarEntrySchema> {}

/** Schema for {@link CalendarDto}. */
export const calendarSchema = z
  .object({
    gardenId: z.guid(),
    myRole: gardenRoleSchema,
    windowsAvailable: z.boolean(),
    hardinessZone: z.number().nullable(),
    lastFrost: monthDaySchema.nullable(),
    firstFrost: monthDaySchema.nullable(),
    entries: z.array(calendarEntrySchema),
    /**
     * The season shown: the current one or the next.
     *
     * @see ADR 0040
     */
    seasonYear: z.number().int().optional(),
    currentSeasonYear: z.number().int().optional(),
    page: z.number().int(),
    pageSize: z.number().int(),
    total: z.number().int(),
  })
  .meta({ id: 'Calendar', description: "A property's planting calendar for one season." });

/** A property's planting calendar for one season. */
export interface CalendarDto extends z.infer<typeof calendarSchema> {}

/** A crop to add to the calendar, as a client sends it. */
export interface CalendarAddDto extends z.input<typeof calendarAddSchema> {}

/**
 * A month averaging this or warmer seldom sees a frost night.
 *
 * @see ADR 0025
 */
export const FROST_RARE_MEAN_C = 7;

/**
 * Frost is rare here: twelve monthly mean temperatures, the coldest at least
 * {@link FROST_RARE_MEAN_C}. Where this holds and there are no frost dates,
 * sowing windows follow the monthly temperatures instead.
 * ponytail: one threshold on the coldest month; a frost-night count per year
 * from the same daily data would be more exact (#569).
 *
 * @param monthlyMeanC - Mean daily temperature in each month, January first,
 *   °C; null, undefined, or fewer than twelve months is not frost-rare.
 * @see ADR 0025
 */
export function frostRare(monthlyMeanC: readonly number[] | null | undefined): boolean {
  return monthlyMeanC?.length === 12 && Math.min(...monthlyMeanC) >= FROST_RARE_MEAN_C;
}
