// What grows where: areas, trays, beds, other shapes on the plan, plantings, seasons, harvests, soil tests, and household companion pairs.
import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  integer,
  real,
  smallint,
  timestamp,
  date,
  uniqueIndex,
  index,
  check,
} from 'drizzle-orm/pg-core';
import { plants } from './catalog';
import { gardens } from './gardens';
import { users } from './accounts';
import { gardenVarieties } from './varieties';

export const gardenAreas = pgTable(
  'garden_areas',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    gardenId: uuid('garden_id')
      .notNull()
      .references(() => gardens.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    nameNormalized: text('name_normalized').notNull(),
    kind: text('kind').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('garden_areas_garden_name_uidx').on(t.gardenId, t.nameNormalized),
    index('garden_areas_garden_id_idx').on(t.gardenId),
  ],
);

export const gardenTrays = pgTable(
  'garden_trays',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    gardenId: uuid('garden_id')
      .notNull()
      .references(() => gardens.id, { onDelete: 'cascade' }),
    areaId: uuid('area_id')
      .notNull()
      .references(() => gardenAreas.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    nameNormalized: text('name_normalized').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('garden_trays_area_name_uidx').on(t.areaId, t.nameNormalized),
    index('garden_trays_garden_id_idx').on(t.gardenId),
  ],
);

export const gardenBeds = pgTable(
  'garden_beds',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    gardenId: uuid('garden_id')
      .notNull()
      .references(() => gardens.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    nameNormalized: text('name_normalized').notNull(),
    originXInches: integer('origin_x_inches'),
    originYInches: integer('origin_y_inches'),
    lengthInches: integer('length_inches'),
    widthInches: integer('width_inches'),
    orientation: smallint('orientation').notNull().default(0),
    sun: text('sun'),
    /** Every bed is in an area, which decides what it takes (migration 0022). */
    areaId: uuid('area_id')
      .notNull()
      .references(() => gardenAreas.id, { onDelete: 'cascade' }),
    site: text('site').notNull().default('in_ground'),
    station: text('station'),
    mulch: text('mulch').notNull().default('none'),
    /** The member who looks after the bed: its tasks are theirs (#306). Cleared when they leave. */
    assigneeId: uuid('assignee_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('garden_beds_garden_name_uidx').on(t.gardenId, t.nameNormalized),
    index('garden_beds_garden_id_idx').on(t.gardenId),
    // Moving or deleting an area finds its beds.
    index('garden_beds_area_id_idx').on(t.areaId),
  ],
);

export const gardenNonPlantingAreas = pgTable(
  'garden_non_planting_areas',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    gardenId: uuid('garden_id')
      .notNull()
      .references(() => gardens.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    nameNormalized: text('name_normalized').notNull(),
    originXInches: integer('origin_x_inches').notNull(),
    originYInches: integer('origin_y_inches').notNull(),
    lengthInches: integer('length_inches').notNull(),
    widthInches: integer('width_inches').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('garden_non_planting_areas_garden_name_uidx').on(t.gardenId, t.nameNormalized),
    index('garden_non_planting_areas_garden_id_idx').on(t.gardenId),
  ],
);

export const gardenPlantings = pgTable(
  'garden_plantings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    gardenId: uuid('garden_id')
      .notNull()
      .references(() => gardens.id, { onDelete: 'cascade' }),
    plantId: uuid('plant_id')
      .notNull()
      .references(() => plants.id, { onDelete: 'restrict' }),
    /**
     * The property's own variety of the plant (#308); null for the plant as the
     * catalog has it. No action, not restrict: deleting a property removes its
     * plantings and varieties in one statement, checked at its end.
     */
    varietyId: uuid('variety_id').references(() => gardenVarieties.id, { onDelete: 'no action' }),
    bedId: uuid('bed_id').references(() => gardenBeds.id, { onDelete: 'set null' }),
    trayId: uuid('tray_id').references(() => gardenTrays.id, { onDelete: 'set null' }),
    /** The day the household means to sow or plant out (ADR 0040). */
    plannedOn: date('planned_on', { mode: 'string' }),
    /** The day it really happened; empty while the planting is planned. */
    plantedOn: date('planted_on', { mode: 'string' }),
    harvestedOn: date('harvested_on', { mode: 'string' }),
    layoutXInches: integer('layout_x_inches'),
    layoutYInches: integer('layout_y_inches'),
    startMethod: text('start_method').notNull().default('direct_seed'),
    indoorStartedOn: date('indoor_started_on', { mode: 'string' }),
    seasonYear: integer('season_year')
      .notNull()
      .default(sql`(EXTRACT(YEAR FROM CURRENT_DATE))::int`),
    life: text('life').notNull().default('annual'),
    note: text('note'),
    photo: text('photo'),
    plantedYear: integer('planted_year'),
    rootstock: text('rootstock'),
    yearsToFruit: integer('years_to_fruit'),
    spacingFeet: integer('spacing_feet'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    clientMutationId: text('client_mutation_id'),
  },
  (t) => [
    index('garden_plantings_garden_created_idx').on(t.gardenId, t.createdAt),
    index('garden_plantings_bed_id_idx').on(t.bedId),
    index('garden_plantings_tray_id_idx').on(t.trayId),
    index('garden_plantings_plant_id_idx').on(t.plantId),
    index('garden_plantings_variety_id_idx').on(t.varietyId),
  ],
);

export const gardenSeasons = pgTable(
  'garden_seasons',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    gardenId: uuid('garden_id')
      .notNull()
      .references(() => gardens.id, { onDelete: 'cascade' }),
    year: integer('year').notNull(),
    status: text('status').notNull().default('open'),
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (t) => [uniqueIndex('garden_seasons_garden_year_uidx').on(t.gardenId, t.year)],
);

export const gardenPlantingHarvests = pgTable(
  'garden_planting_harvests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    plantingId: uuid('planting_id')
      .notNull()
      .references(() => gardenPlantings.id, { onDelete: 'cascade' }),
    harvestedOn: date('harvested_on', { mode: 'string' }).notNull(),
    /** How much was picked that day (ADR 0038): a weight, a count, both, or neither. */
    grams: integer('grams'),
    count: integer('count'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('garden_planting_harvests_amounts', sql`${t.grams} >= 0 AND ${t.count} >= 0`),
    uniqueIndex('garden_planting_harvests_uidx').on(t.plantingId, t.harvestedOn),
    index('garden_planting_harvests_planting_id_idx').on(t.plantingId),
  ],
);

export const companionPairs = pgTable(
  'companion_pairs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    gardenId: uuid('garden_id')
      .notNull()
      .references(() => gardens.id, { onDelete: 'cascade' }),
    plantId: uuid('plant_id')
      .notNull()
      .references(() => plants.id, { onDelete: 'cascade' }),
    otherPlantId: uuid('other_plant_id')
      .notNull()
      .references(() => plants.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('companion_pairs_uidx').on(t.gardenId, t.plantId, t.otherPlantId, t.kind),
    index('companion_pairs_garden_id_idx').on(t.gardenId),
  ],
);

/**
 * Soil tests, as the lab reported them. A test belongs to an area
 * (one sample of its ground) or to a bed whose soil differs, such as a raised
 * bed; the bed's own test wins. The latest one gives advice.
 *
 * @see ADR 0033
 */
export const gardenSoilTests = pgTable(
  'garden_soil_tests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    areaId: uuid('area_id').references(() => gardenAreas.id, { onDelete: 'cascade' }),
    bedId: uuid('bed_id').references(() => gardenBeds.id, { onDelete: 'cascade' }),
    testedOn: date('tested_on', { mode: 'string' }).notNull(),
    lab: text('lab'),
    ph: real('ph'),
    organicMatterPct: real('organic_matter_pct'),
    nitrogen: text('nitrogen'),
    phosphorus: text('phosphorus'),
    potassium: text('potassium'),
    recommendations: text('recommendations'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('garden_soil_tests_area_id_idx').on(t.areaId),
    index('garden_soil_tests_bed_id_idx').on(t.bedId),
    check('garden_soil_tests_one_owner', sql`num_nonnulls(${t.areaId}, ${t.bedId}) = 1`),
  ],
);
