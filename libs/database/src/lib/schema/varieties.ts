// A property's own varieties: ones the catalog does not have, such as a family heirloom (#308).
import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  integer,
  timestamp,
  uniqueIndex,
  index,
  check,
} from 'drizzle-orm/pg-core';
import { plants } from './catalog';
import { gardens } from './gardens';

/**
 * A variety a household keeps in its property, of one catalog plant. Its
 * plantings and seed packets take their growing facts from that plant; only
 * the name, a note, and the days to maturity are the variety's own (ADR 0068).
 */
export const gardenVarieties = pgTable(
  'garden_varieties',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    gardenId: uuid('garden_id')
      .notNull()
      .references(() => gardens.id, { onDelete: 'cascade' }),
    /** The catalog plant it is a variety of. */
    plantId: uuid('plant_id')
      .notNull()
      .references(() => plants.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    nameNormalized: text('name_normalized').notNull(),
    note: text('note'),
    /** Days from sowing or planting out to harvest, in place of the plant's. */
    daysToMaturity: integer('days_to_maturity'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('garden_varieties_name_len', sql`char_length(${t.name}) BETWEEN 1 AND 80`),
    check('garden_varieties_note_len', sql`char_length(${t.note}) <= 500`),
    check('garden_varieties_days', sql`${t.daysToMaturity} BETWEEN 1 AND 730`),
    uniqueIndex('garden_varieties_garden_plant_name_uidx').on(
      t.gardenId,
      t.plantId,
      t.nameNormalized,
    ),
    index('garden_varieties_plant_id_idx').on(t.plantId),
  ],
);
