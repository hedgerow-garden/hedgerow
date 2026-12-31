import { z } from 'zod';
import { gardenRoleSchema } from './garden.schemas';
import { plantStatusSchema, plantTypeSchema } from './plant';
import { isoDate } from './planting.schemas';
import {
  careKindSchema,
  pestMutationSchema,
  pushSubscriptionSchema,
  reminderMutationSchema,
  taskAssigneeSchema,
} from './reminders.schemas';

/**
 * `scout` is a bed's weekly look for pests; the rest are a planting's.
 *
 * @see ADR 0046
 */
export type CareKind = z.infer<typeof careKindSchema>;

/** The task as a verb: "Water", "Fertilize", "Harvest". */
export const CARE_VERBS: Record<CareKind, string> = {
  water: 'Water',
  fertilize: 'Fertilize',
  harvest: 'Harvest',
  sow: 'Sow',
  scout: 'Scout',
};
export type CareAction = 'completed' | 'dismissed';

/** Schema for {@link ReminderUrgency}. */
export const reminderUrgencySchema = z
  .enum(['overdue', 'dueToday', 'upcoming'])
  .meta({ id: 'ReminderUrgency' });

/** How soon a task is due. */
export type ReminderUrgency = z.infer<typeof reminderUrgencySchema>;

/** Schema for {@link ScoutPestDto}. */
export const scoutPestSchema = z
  .object({ id: z.string(), name: z.string() })
  .meta({ id: 'ScoutPest', description: 'A pest a Scout task names.' });

/**
 * A pest a Scout task names, or one marked not a problem at a property.
 *
 * @see ADR 0047
 */
export interface ScoutPestDto extends z.infer<typeof scoutPestSchema> {}

/** Schema for {@link ReminderItemDto}. */
export const reminderItemSchema = z
  .object({
    /**
     * The planting the task is for; for a Scout task, its bed.
     *
     * @see ADR 0046
     */
    plantingId: z.guid(),
    kind: careKindSchema,
    dueOn: isoDate,
    urgency: reminderUrgencySchema,
    intervalDays: z.number().int().nullable(),
    /** The planting's plant; empty for a Scout task, which is a bed's. */
    plantId: z.string(),
    commonName: z.string(),
    species: z.string(),
    cultivar: z.string().nullable(),
    plantType: plantTypeSchema,
    status: plantStatusSchema,
    required: z.boolean(),
    rainNote: z.string().nullable(),
    bedId: z.guid().nullable().optional(),
    bedName: z.string().nullable().optional(),
    /** Watering by water balance: how far the soil is below full, in mm, on `dueOn`. */
    deficitMm: z.number().nullable().optional(),
    /** A Scout task: the pests to look for in the bed this week. */
    pests: z.array(scoutPestSchema).optional(),
    /** The member who looks after the task's bed; absent or null when the household shares it. */
    assignee: taskAssigneeSchema.nullable().optional(),
  })
  .meta({ id: 'ReminderItem', description: 'One care task.' });

/** One care task: what to do for a planting (or, for Scout, a bed), and when. */
export interface ReminderItemDto extends z.infer<typeof reminderItemSchema> {}

/** Schema for {@link ReminderListDto}. */
export const reminderListSchema = z
  .object({
    gardenId: z.guid(),
    asOf: isoDate,
    myRole: gardenRoleSchema,
    items: z.array(reminderItemSchema),
    outlookOn: isoDate.nullable(),
    /** Pests the household marked not a problem here; Scout tasks leave them out. */
    ignoredPests: z.array(scoutPestSchema).optional(),
  })
  .meta({ id: 'ReminderList', description: "A property's care tasks as of a day." });

/** A property's care tasks as of a day. */
export interface ReminderListDto extends z.infer<typeof reminderListSchema> {}

/** Who looks after a bed; see {@link taskAssigneeSchema}. */
export interface TaskAssigneeDto extends z.infer<typeof taskAssigneeSchema> {}

/** Schema for {@link DoneTaskDto}. */
export const doneTaskSchema = z
  .object({
    kind: careKindSchema,
    /** The planting's plant; null for a Scout task, which is a bed's. */
    commonName: z.string().nullable(),
    bedName: z.string().nullable(),
    /** The day it was done, YYYY-MM-DD (UTC). */
    doneOn: isoDate,
    /** The member who did it, by name; null for tasks done before #306 or by a member who left. */
    doneBy: z.string().nullable(),
  })
  .meta({ id: 'DoneTask', description: 'A care task a member did.' });

/** A care task a member did, for the Tasks page's Recently done list. */
export interface DoneTaskDto extends z.infer<typeof doneTaskSchema> {}

/** Schema for {@link DoneTaskListDto}. */
export const doneTaskListSchema = z
  .object({
    items: z.array(doneTaskSchema),
    /** True when more tasks were done in the 30 days than `items` holds. */
    hasMore: z.boolean(),
  })
  .meta({ id: 'DoneTaskList', description: "A property's care tasks done lately, newest first." });

/** A property's newest care tasks done in the last 30 days, newest first. */
export interface DoneTaskListDto extends z.infer<typeof doneTaskListSchema> {}

/** A pest to mark not a problem, or a problem again. */
export interface PestMutationDto extends z.input<typeof pestMutationSchema> {}

/** A task to complete, undo, or dismiss. */
export interface ReminderMutationDto extends z.input<typeof reminderMutationSchema> {}

/** Schema for {@link NotificationSettingsDto}. */
export const notificationSettingsSchema = z
  .object({
    /** Web push is set up on the server (VAPID keys). */
    pushAvailable: z.boolean(),
    /** The server's VAPID public key, for the browser to subscribe with. */
    vapidPublicKey: z.string().nullable(),
    /** Email is set up on the server (SMTP). */
    emailAvailable: z.boolean(),
    emailDigest: z.boolean(),
    /** Browsers and phones this member turned push on for. */
    pushDevices: z.number().int(),
    /** The hour of the member's day reminders go out from, 0 to 23. */
    reminderHour: z.number().int(),
    /**
     * The member's IANA time zone; null until set, when the server's is used
     * (ADR 0061).
     */
    timeZone: z.string().nullable(),
  })
  .meta({ id: 'NotificationSettings', description: "A member's reminder settings." });

/** A member's reminder settings and what this install can send. */
export interface NotificationSettingsDto extends z.infer<typeof notificationSettingsSchema> {}

/** A browser's push subscription, as it sends it. */
export interface PushSubscriptionDto extends z.input<typeof pushSubscriptionSchema> {}

/** Schema for {@link CalendarFeedDto}. */
export const calendarFeedSchema = z
  .object({
    /** When the link was made, ISO 8601; `null` when there is none. */
    madeAt: z.string().nullable(),
  })
  .meta({ id: 'CalendarFeed', description: 'Whether a member has a calendar link.' });

/**
 * Whether a member has a calendar link for a property.
 *
 * @see ADR 0055
 */
export interface CalendarFeedDto extends z.infer<typeof calendarFeedSchema> {}

/** Schema for {@link CalendarFeedLinkDto}. */
export const calendarFeedLinkSchema = z
  .object({ token: z.string() })
  .meta({ id: 'CalendarFeedLink', description: "A new calendar link's token, shown once." });

/** A new calendar link's token: shown once, never stored. */
export interface CalendarFeedLinkDto extends z.infer<typeof calendarFeedLinkSchema> {}
