// Care and reminders: care, scout, and pest records, and how reminders reach a member (push, email deliveries, calendar links).
import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  timestamp,
  date,
  uniqueIndex,
  index,
  primaryKey,
  check,
} from 'drizzle-orm/pg-core';
import { users } from './accounts';
import { gardens } from './gardens';
import { gardenBeds, gardenPlantings } from './plantings';

/** A browser or phone a member turned push reminders on for. */
export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    endpoint: text('endpoint').notNull(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('push_subscriptions_endpoint_uidx').on(t.endpoint),
    index('push_subscriptions_user_id_idx').on(t.userId),
  ],
);

/** One row per member, channel, and day sent, so a reminder goes out once a day. */
export const reminderDeliveries = pgTable(
  'reminder_deliveries',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channel: text('channel').notNull(),
    sentOn: date('sent_on').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.channel, t.sentOn] })],
);

/**
 * A member's calendar link for a property: one each, shown once. Only the
 * token's SHA-256 is stored; a new link replaces the row. The link stops
 * working when the member leaves the property, and goes with either.
 *
 * @see ADR 0055
 */
export const calendarFeeds = pgTable(
  'calendar_feeds',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    gardenId: uuid('garden_id')
      .notNull()
      .references(() => gardens.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('calendar_feeds_user_garden_uidx').on(t.userId, t.gardenId),
    index('calendar_feeds_garden_id_idx').on(t.gardenId),
  ],
);

export const gardenCareEvents = pgTable(
  'garden_care_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    plantingId: uuid('planting_id')
      .notNull()
      .references(() => gardenPlantings.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    occurrenceOn: date('occurrence_on', { mode: 'string' }).notNull(),
    action: text('action').notNull(),
    /** Who did or dismissed it; null before it was kept (#306) or once they deleted their account. */
    doneBy: uuid('done_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('garden_care_events_occurrence_uidx').on(t.plantingId, t.kind, t.occurrenceOn),
    index('garden_care_events_planting_id_idx').on(t.plantingId),
  ],
);

/**
 * A bed's weekly Scout task done or dismissed. Scouting is per
 * bed, not per planting, so it has its own table beside the care events.
 *
 * @see ADR 0046
 */
export const gardenScoutEvents = pgTable(
  'garden_scout_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bedId: uuid('bed_id')
      .notNull()
      .references(() => gardenBeds.id, { onDelete: 'cascade' }),
    occurrenceOn: date('occurrence_on', { mode: 'string' }).notNull(),
    action: text('action').notNull(),
    /** Who did or dismissed it (#306). */
    doneBy: uuid('done_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('garden_scout_events_occurrence_uidx').on(t.bedId, t.occurrenceOn)],
);

/**
 * A bed covered against a night's frost (row cover, a cold frame): that
 * night's frost alert leaves the bed out. One row per bed and night.
 *
 * @see ADR 0032
 */
export const gardenFrostCovers = pgTable(
  'garden_frost_covers',
  {
    bedId: uuid('bed_id')
      .notNull()
      .references(() => gardenBeds.id, { onDelete: 'cascade' }),
    coveredOn: date('covered_on', { mode: 'string' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.bedId, t.coveredOn] })],
);

/**
 * Pests a household marked not a problem at its property. Scout
 * tasks there leave them out. A pest id, not a reference: the catalog's pests
 * are replaced on each import, and a pest that leaves it is simply not named.
 *
 * @see ADR 0047
 */
export const gardenIgnoredPests = pgTable(
  'garden_ignored_pests',
  {
    gardenId: uuid('garden_id')
      .notNull()
      .references(() => gardens.id, { onDelete: 'cascade' }),
    pestId: text('pest_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.gardenId, t.pestId] })],
);

/**
 * A property's own pests, for anything the shared catalog doesn't list: a
 * name and the crops it attacks. The shared catalog is never
 * changed by a household. Names are unique in a property, ignoring case.
 *
 * @see ADR 0051
 */
export const gardenPests = pgTable(
  'garden_pests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    gardenId: uuid('garden_id')
      .notNull()
      .references(() => gardens.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    crops: text('crops').array().notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('garden_pests_name_uidx').on(t.gardenId, sql`lower(${t.name})`)],
);

/**
 * A pest seen on a bed on a day. The pest is exactly one of a
 * shared catalog pest (its id as text, as garden_ignored_pests keeps it, since
 * the catalog is replaced on each import) or one of the property's own pests,
 * which cannot be deleted while it has sightings.
 *
 * @see ADR 0051
 */
export const gardenPestSightings = pgTable(
  'garden_pest_sightings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    gardenId: uuid('garden_id')
      .notNull()
      .references(() => gardens.id, { onDelete: 'cascade' }),
    bedId: uuid('bed_id')
      .notNull()
      .references(() => gardenBeds.id, { onDelete: 'cascade' }),
    plantingId: uuid('planting_id').references(() => gardenPlantings.id, { onDelete: 'set null' }),
    catalogPestId: text('catalog_pest_id'),
    // No action, not restrict: deleting one of the property's pests with
    // sightings is refused, but deleting the whole property cascades to both
    // tables in one statement, which restrict would refuse.
    gardenPestId: uuid('garden_pest_id').references(() => gardenPests.id),
    seenOn: date('seen_on', { mode: 'string' }).notNull(),
    severity: text('severity').notNull(),
    note: text('note'),
    recordedBy: uuid('recorded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('garden_pest_sightings_garden_id_idx').on(t.gardenId),
    index('garden_pest_sightings_bed_id_idx').on(t.bedId),
    index('garden_pest_sightings_garden_pest_id_idx').on(t.gardenPestId),
    check(
      'garden_pest_sightings_one_pest',
      sql`num_nonnulls(${t.catalogPestId}, ${t.gardenPestId}) = 1`,
    ),
    check('garden_pest_sightings_severity', sql`${t.severity} in ('few', 'spreading', 'damaging')`),
  ],
);
