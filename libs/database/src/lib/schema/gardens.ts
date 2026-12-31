// Properties and who may use them.
import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  integer,
  real,
  doublePrecision,
  timestamp,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import { users } from './accounts';

export const gardens = pgTable(
  'gardens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    nameNormalized: text('name_normalized').notNull(),
    notes: text('notes'),
    hardinessZone: integer('hardiness_zone'),
    lastFrostMonth: integer('last_frost_month'),
    lastFrostDay: integer('last_frost_day'),
    firstFrostMonth: integer('first_frost_month'),
    firstFrostDay: integer('first_frost_day'),
    /** Mean daily temperature per month, January first, °C (ADR 0025). */
    monthlyMeanC: real('monthly_mean_c').array(),
    /** 1-in-10 frost dates from the climate data (ADR 0027). */
    lateLastFrostMonth: integer('late_last_frost_month'),
    lateLastFrostDay: integer('late_last_frost_day'),
    earlyFirstFrostMonth: integer('early_first_frost_month'),
    earlyFirstFrostDay: integer('early_first_frost_day'),
    lengthInches: integer('length_inches').notNull().default(240),
    widthInches: integer('width_inches').notNull().default(120),
    formattedAddress: text('formatted_address'),
    latitude: doublePrecision('latitude'),
    longitude: doublePrecision('longitude'),
    placeId: text('place_id'),
    /** ISO 3166-1 alpha-2 from the confirmed address; null for properties saved before it was kept. */
    countryCode: text('country_code'),
    /**
     * The pin (`latitude,longitude`) whose country lookup found none, so it is
     * not asked again; a moved pin is asked about afresh (#343).
     */
    countryMissedPin: text('country_missed_pin'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('gardens_owner_name_uidx').on(t.ownerId, t.nameNormalized),
    index('gardens_owner_id_idx').on(t.ownerId),
  ],
);

export const gardenMemberships = pgTable(
  'garden_memberships',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    gardenId: uuid('garden_id')
      .notNull()
      .references(() => gardens.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('garden_memberships_garden_user_uidx').on(t.gardenId, t.userId),
    uniqueIndex('garden_memberships_one_owner_uidx')
      .on(t.gardenId)
      .where(sql`${t.role} = 'owner'`),
    index('garden_memberships_user_id_idx').on(t.userId),
  ],
);
