import { z } from 'zod';
import {
  gardenCreateSchema,
  gardenInviteSchema,
  gardenMemberPatchSchema,
  gardenPatchSchema,
  gardenRoleSchema,
  monthDaySchema,
  placeCandidateSchema,
} from './garden.schemas';
import { companionPairDtoSchema } from './layout';
import { isoDate } from './planting.schemas';
import { careKindSchema, taskAssigneeSchema } from './reminders.schemas';

/** What a member may do with a property. */
export type GardenRole = z.infer<typeof gardenRoleSchema>;

/** A day of the year, such as a frost date. */
export interface MonthDayDto extends z.infer<typeof monthDaySchema> {}

/** Schema for {@link MemberDto}. */
export const memberSchema = z
  .object({
    userId: z.guid(),
    email: z.string(),
    displayName: z.string().nullable(),
    role: gardenRoleSchema,
  })
  .meta({ id: 'Member', description: 'A member of a property, with their role.' });

/** A member of a property, with their role. */
export interface MemberDto extends z.infer<typeof memberSchema> {}

/** Schema for a property's members. */
export const memberListSchema = z
  .object({ members: z.array(memberSchema) })
  .meta({ id: 'MemberList', description: "A property's members." });

/** Schema for {@link PlanOutlineRectDto}. */
export const planOutlineRectSchema = z
  .object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() })
  .meta({ id: 'PlanOutlineRect', description: 'A bed as drawn on the plan, in inches.' });

/** A bed as drawn on the plan: its corner and its size once turned. */
export interface PlanOutlineRectDto extends z.infer<typeof planOutlineRectSchema> {}

/** Schema for {@link GardenPlanOutlineDto}. */
export const gardenPlanOutlineSchema = z
  .object({
    lengthInches: z.number(),
    widthInches: z.number(),
    beds: z.array(planOutlineRectSchema),
  })
  .meta({ id: 'GardenPlanOutline', description: "A property's size and its sized beds." });

/** A property's size and each sized bed's outline, in inches. */
export interface GardenPlanOutlineDto extends z.infer<typeof gardenPlanOutlineSchema> {}

/** Schema for {@link GardenSummaryDto}. */
export const gardenSummarySchema = z
  .object({
    id: z.guid(),
    name: z.string(),
    hardinessZone: z.number().nullable(),
    myRole: gardenRoleSchema,
    bedCount: z.number().int(),
    placementCount: z.number().int(),
    overdueCount: z.number().int().optional(),
    thisWeekCount: z.number().int().optional(),
    /** The property's size and each sized bed's outline, in inches, for a small plan on its card. */
    plan: gardenPlanOutlineSchema.optional(),
  })
  .meta({ id: 'GardenSummary', description: 'A property as its card shows it.' });

/** A property as its card shows it. */
export interface GardenSummaryDto extends z.infer<typeof gardenSummarySchema> {}

/** Schema for one page of {@link GardenSummaryDto}. */
export const gardenPageSchema = z
  .object({
    items: z.array(gardenSummarySchema),
    page: z.number().int(),
    pageSize: z.number().int(),
    totalCount: z.number().int(),
  })
  .meta({ id: 'GardenPage', description: "One page of the member's properties." });

/** Schema for {@link TodayTaskDto}'s `reminder`. */
export const todayTaskReminderSchema = z
  .object({
    plantingId: z.guid(),
    kind: careKindSchema,
    dueOn: isoDate,
    intervalDays: z.number().int().nullable(),
  })
  .meta({ id: 'TodayTaskReminder', description: 'The care reminder a task completes.' });

/** Schema for {@link TodayTaskDto}. */
export const todayTaskSchema = z
  .object({
    gardenId: z.guid(),
    gardenName: z.string(),
    kind: z.enum(['overdue', 'dueToday', 'thisWeek']),
    title: z.string(),
    bedName: z.string().nullable(),
    /** Care tasks (overdue, due today) carry the reminder, so Today can complete it. */
    reminder: todayTaskReminderSchema.optional(),
    /** Members who can only view see tasks but cannot complete them. */
    canEdit: z.boolean().optional(),
    /** The member who looks after the task's bed, when one does (#306). */
    assignee: taskAssigneeSchema.optional(),
  })
  .meta({ id: 'TodayTask', description: 'One task on Today.' });

/** One task on Today. */
export interface TodayTaskDto extends z.infer<typeof todayTaskSchema> {}

/** Schema for {@link WeatherAlertDto}'s `plantings`. */
export const alertPlantingSchema = z
  .object({
    name: z.string(),
    bedName: z.string().nullable(),
    /** Its bed, to mark covered; absent from older cached copies. */
    bedId: z.guid().nullable().optional(),
  })
  .meta({ id: 'AlertPlanting', description: 'A plant in a bed that the weather puts at risk.' });

/** Schema for a bed a frost alert leaves out because it is covered. */
export const coveredBedSchema = z
  .object({ bedId: z.guid(), bedName: z.string() })
  .meta({ id: 'CoveredBed', description: 'A bed covered against the frost night of an alert.' });

/** Schema for {@link WeatherAlertDto}. */
export const weatherAlertSchema = z
  .object({
    kind: z.enum(['frost', 'heat']),
    /** The day it is forecast, YYYY-MM-DD. */
    date: isoDate,
    /** The forecast low (frost) or high (heat) that day, °C. */
    tempC: z.number(),
    /** The plants in beds at risk, by name, with their bed; empty when every bed is covered. */
    plantings: z.array(alertPlantingSchema),
    /**
     * Beds at risk that a member covered for this night, so left out of
     * `plantings`; frost only, and absent from older cached copies.
     */
    covered: z.array(coveredBedSchema).optional(),
  })
  .meta({ id: 'WeatherAlert', description: 'Frost or heat ahead that can hurt plants in beds.' });

/**
 * Weather in the next few days that can hurt plants in beds: frost for crops
 * that cannot take it, or heat above a crop's growing range. Advice only.
 */
export interface WeatherAlertDto extends z.infer<typeof weatherAlertSchema> {}

/** Schema for {@link TodayDto}'s `alerts`. */
export const gardenWeatherAlertSchema = weatherAlertSchema
  .extend({ gardenId: z.guid(), gardenName: z.string() })
  .meta({ id: 'GardenWeatherAlert', description: 'A weather alert, with its property.' });

/** Schema for {@link TodayDto}'s `gardens`. */
export const todayGardenCountSchema = z
  .object({ id: z.guid(), overdue: z.number().int(), thisWeek: z.number().int() })
  .meta({ id: 'TodayGardenCount', description: "A property's overdue and this week's tasks." });

/** Schema for {@link TodayDto}. */
export const todaySchema = z
  .object({
    tasks: z.array(todayTaskSchema),
    gardens: z.array(todayGardenCountSchema),
    /** Frost and heat ahead for each property; absent from older cached copies. */
    alerts: z.array(gardenWeatherAlertSchema).optional(),
  })
  .meta({ id: 'Today', description: "Today's tasks and weather across the member's properties." });

/** Today's tasks and weather across the member's properties. */
export interface TodayDto extends z.infer<typeof todaySchema> {}

/** Schema for {@link SeasonPlantingDto}. */
export const seasonPlantingSchema = z
  .object({
    id: z.guid(),
    plantId: z.guid(),
    commonName: z.string(),
    bedId: z.guid().nullable(),
    bedName: z.string().nullable(),
    note: z.string().nullable(),
    harvestedOn: isoDate.nullable(),
    life: z.enum(['annual', 'perennial', 'tree']),
    family: z.string().nullable().optional(),
  })
  .meta({ id: 'SeasonPlanting', description: 'A planting in the season review.' });

/** A planting in the season review. */
export interface SeasonPlantingDto extends z.infer<typeof seasonPlantingSchema> {}

/** Schema for {@link SeasonDto}'s `plantAgain`. */
export const plantAgainSchema = z
  .object({ plantId: z.guid(), bedId: z.guid(), commonName: z.string(), bedName: z.string() })
  .meta({ id: 'PlantAgain', description: 'A plant to grow again, in the bed it grew in.' });

/** Schema for {@link SeasonDto}'s `householdPlants`. */
export const householdPlantSchema = z
  .object({ id: z.guid(), commonName: z.string() })
  .meta({ id: 'HouseholdPlant', description: 'A plant the household grew, for a new pair.' });

/** Schema for {@link SeasonDto}. */
export const seasonSchema = z
  .object({
    openYear: z.number().int(),
    closedYear: z.number().int().nullable(),
    review: z.array(seasonPlantingSchema),
    plantAgain: z.array(plantAgainSchema),
    pairs: z.array(companionPairDtoSchema),
    householdPlants: z.array(householdPlantSchema),
  })
  .meta({ id: 'Season', description: "A property's season: its review, and what to plant again." });

/** A property's season: its review, and what to plant again. */
export interface SeasonDto extends z.infer<typeof seasonSchema> {}

/** Schema for {@link GardenDetailDto}'s `frostRisk`. */
export const frostRiskSchema = z
  .object({ lateLastFrost: monthDaySchema, earlyFirstFrost: monthDaySchema })
  .meta({ id: 'FrostRisk', description: 'Frost dates passed in 1 year in 10.' });

/** Schema for {@link GardenDetailDto}. */
export const gardenDetailSchema = gardenSummarySchema
  .extend({
    notes: z.string().nullable(),
    lastFrost: monthDaySchema.nullable(),
    firstFrost: monthDaySchema.nullable(),
    /**
     * No frost dates, but monthly temperatures place sowing instead.
     *
     * @see ADR 0025
     */
    frostFree: z.boolean(),
    /** Mean daily temperature in each month, January first, °C; null when unknown. */
    monthlyMeanC: z.array(z.number()).nullable(),
    /** From the climate data: frost after `lateLastFrost` in 1 spring in 10, before `earlyFirstFrost` in 1 autumn in 10. */
    frostRisk: frostRiskSchema.nullable(),
    lengthInches: z.number(),
    widthInches: z.number(),
    ownerUserId: z.guid(),
    members: z.array(memberSchema),
    updatedAt: z.string(),
    place: placeCandidateSchema.nullable(),
  })
  .meta({ id: 'GardenDetail', description: 'A property, with its climate and members.' });

/** A property, with its climate and members. */
export interface GardenDetailDto extends z.infer<typeof gardenDetailSchema> {}

/** Schema for {@link GardenWriteDto}. */
export const gardenWriteSchema = gardenDetailSchema
  .extend({ seasonNotice: z.string().nullable() })
  .meta({ id: 'GardenWrite', description: 'A property as saved, with any season notice.' });

/** A property as saved, with a notice when the change moved its season. */
export interface GardenWriteDto extends z.infer<typeof gardenWriteSchema> {}

/** A new property, as a client sends it. */
export interface GardenCreateDto extends z.input<typeof gardenCreateSchema> {}

/** A change to a property, as a client sends it. */
export interface GardenPatchDto extends z.input<typeof gardenPatchSchema> {}

/** An invitation to a property. */
export interface GardenInviteDto extends z.input<typeof gardenInviteSchema> {}

/** A member's new role. */
export interface GardenMemberPatchDto extends z.input<typeof gardenMemberPatchSchema> {}
