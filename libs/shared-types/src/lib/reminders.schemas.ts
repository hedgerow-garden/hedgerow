import { z } from 'zod';
import { isoDate } from './planting.schemas';

/** What a care task asks for. */
export const careKindSchema = z
  .enum(['water', 'fertilize', 'harvest', 'sow', 'scout'], { error: 'Care kind is required' })
  .meta({ id: 'CareKind' });

/** A task to complete, undo, or dismiss. */
export const reminderMutationSchema = z
  .object({
    plantingId: z.uuid({ error: 'A planting or bed is required' }),
    kind: careKindSchema,
    dueOn: isoDate,
    /**
     * The member's today, for a done Sow task: the planting was planted on it.
     *
     * @see ADR 0040
     */
    doneOn: isoDate.optional(),
  })
  .meta({ id: 'ReminderMutation', description: 'A task to complete, undo, or dismiss.' });

/** A bed covered, or uncovered, against one night's frost (ADR 0032). */
export const frostCoverSchema = z
  .object({
    bedId: z.uuid({ error: 'A bed is required' }),
    /** The frost night, as the alert dates it. */
    date: isoDate,
  })
  .meta({ id: 'FrostCover', description: "A bed covered against one night's frost." });

/** A bed and frost night to cover or uncover; see {@link frostCoverSchema}. */
export interface FrostCoverDto extends z.infer<typeof frostCoverSchema> {}

/** The member who looks after a bed, so its tasks go to them (#306). */
export const taskAssigneeSchema = z
  .object({ userId: z.guid(), name: z.string() })
  .meta({ id: 'TaskAssignee', description: 'The member who looks after a bed.' });

/** Who is to look after a bed; `null` gives it back to the whole household. */
export const bedAssigneeSchema = z
  .object({
    userId: z.uuid({ error: 'Choose a member of this property' }).nullable(),
  })
  .meta({ id: 'BedAssignee', description: 'Who is to look after a bed.' });

/** A dataset pest id, such as `colorado-potato-beetle`. */
const pestIdRequired = 'A pest id is required';

/** A dataset pest id, such as `colorado-potato-beetle`. */
export const pestMutationSchema = z
  .object({
    pestId: z
      .string({ error: pestIdRequired })
      .max(80, pestIdRequired)
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, pestIdRequired),
  })
  .meta({ id: 'PestMutation', description: 'A pest to mark not a problem, or a problem again.' });

/** The member's today, `?asOf=YYYY-MM-DD`. */
export const asOfQuerySchema = z.object({ asOf: isoDate });

// A push service URL and the browser's keys (base64url). Bounded so a client
// cannot store arbitrary amounts of data.
const invalidSubscription = 'Invalid push subscription';
const base64url = z
  .string({ error: invalidSubscription })
  .min(1, invalidSubscription)
  .max(256, invalidSubscription)
  .regex(/^[A-Za-z0-9_-]+=*$/, invalidSubscription);

/**
 * The browsers' push services. The server sends to the endpoint a browser
 * gives it, so only these hosts are accepted; anything else could point the
 * server at an internal address.
 */
const PUSH_SERVICE_HOSTS = [
  'fcm.googleapis.com', // Chrome, Edge, Android
  'updates.push.services.mozilla.com', // Firefox
  'web.push.apple.com', // Safari
  '.notify.windows.com', // Windows (WNS)
];

/**
 * Whether a push subscription endpoint is an HTTPS URL on a known browser push
 * service, so the server never sends to an arbitrary host.
 *
 * @returns False for an invalid URL, one not on HTTPS, one with an explicit
 *   port, or one on an unknown host.
 */
export function isPushServiceUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.port !== '') return false;
    return PUSH_SERVICE_HOSTS.some((host) =>
      host.startsWith('.') ? url.hostname.endsWith(host) : url.hostname === host,
    );
  } catch {
    return false;
  }
}

/** A browser's push subscription. */
export const pushSubscriptionSchema = z
  .object({
    endpoint: z
      .string({ error: invalidSubscription })
      .max(2048, invalidSubscription)
      .refine(isPushServiceUrl, 'Not a browser push service'),
    keys: z.object({ p256dh: base64url, auth: base64url }, { error: invalidSubscription }),
  })
  .meta({ id: 'PushSubscription', description: "A browser's push subscription." });

/** The push subscription to remove. */
export const pushUnsubscribeSchema = z
  .object({ endpoint: z.url({ error: invalidSubscription }).max(2048, invalidSubscription) })
  .meta({ id: 'PushUnsubscribe', description: 'The push subscription to remove.' });

/** Email reminders on or off. */
export const emailDigestSchema = z
  .object({ enabled: z.boolean({ error: 'Choose on or off' }) })
  .meta({ id: 'EmailDigest', description: 'Email reminders on or off.' });

/**
 * Whether this runtime knows a time zone by its IANA name, such as
 * `Europe/London`. Browsers and Node share the same tz database (ICU).
 */
export function isTimeZone(name: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

const unknownTimeZone = 'Choose a time zone from the list';

/** The member's time zone for reminders (ADR 0061). */
export const timeZoneSchema = z
  .object(
    {
      timeZone: z
        .string({ error: unknownTimeZone })
        .max(64, unknownTimeZone)
        .refine(isTimeZone, unknownTimeZone),
    },
    { error: unknownTimeZone },
  )
  .meta({ id: 'TimeZoneBody', description: "The member's time zone, by its IANA name." });

/** Who is to look after a bed, as parsed. */
export type BedAssignee = z.infer<typeof bedAssigneeSchema>;
/** A task to complete, undo, or dismiss, as parsed. */
export type ReminderMutation = z.infer<typeof reminderMutationSchema>;
/** The member's today, as parsed. */
export type AsOfQuery = z.infer<typeof asOfQuerySchema>;
