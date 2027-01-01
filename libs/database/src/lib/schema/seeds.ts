// A property's seed packets: what seed the household has on hand (#307).
import { sql } from 'drizzle-orm';
import { pgTable, uuid, text, integer, real, timestamp, index, check } from 'drizzle-orm/pg-core';
import { plants } from './catalog';
import { gardens } from './gardens';
import { gardenVarieties } from './varieties';

/**
 * A packet of one catalog plant's seed. How much is left is a weight, a
 * count, both, or neither (like a harvest, ADR 0038); members change it by
 * hand, as nothing sown takes seed off it.
 */
export const gardenSeedPackets = pgTable(
  'garden_seed_packets',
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
    /** The season the seed was packed for, as printed on the packet. */
    packedForYear: integer('packed_for_year'),
    grams: real('grams'),
    seeds: integer('seeds'),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'garden_seed_packets_amounts',
      sql`${t.grams} >= 0 AND ${t.seeds} >= 0 AND ${t.packedForYear} BETWEEN 1900 AND 2500`,
    ),
    check('garden_seed_packets_note_len', sql`char_length(${t.note}) <= 500`),
    index('garden_seed_packets_garden_id_idx').on(t.gardenId),
    index('garden_seed_packets_variety_id_idx').on(t.varietyId),
  ],
);
