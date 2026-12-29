// The journal: dated notes on a property, a bed, or a planting, with photos (ADR 0063).
import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  timestamp,
  date,
  index,
  integer,
  check,
  customType,
} from 'drizzle-orm/pg-core';
import { users } from './accounts';
import { gardens } from './gardens';
import { gardenBeds, gardenPlantings } from './plantings';

/** Postgres `bytea`, read and written as a Buffer. */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

/** A dated note. A bed or planting it was about may be deleted; the note stays on the property. */
export const gardenJournalEntries = pgTable(
  'garden_journal_entries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    gardenId: uuid('garden_id')
      .notNull()
      .references(() => gardens.id, { onDelete: 'cascade' }),
    bedId: uuid('bed_id').references(() => gardenBeds.id, { onDelete: 'set null' }),
    plantingId: uuid('planting_id').references(() => gardenPlantings.id, { onDelete: 'set null' }),
    writtenOn: date('written_on', { mode: 'string' }).notNull(),
    note: text('note').notNull(),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('garden_journal_entries_garden_day_idx').on(t.gardenId, t.writtenOn),
    check('garden_journal_entries_note_len', sql`char_length(${t.note}) between 1 and 4000`),
  ],
);

/**
 * A photo on a journal entry: what it is. Its bytes are in the photo store
 * (Postgres or S3), under the property and the photo's id.
 */
export const gardenJournalPhotos = pgTable(
  'garden_journal_photos',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    entryId: uuid('entry_id')
      .notNull()
      .references(() => gardenJournalEntries.id, { onDelete: 'cascade' }),
    gardenId: uuid('garden_id')
      .notNull()
      .references(() => gardens.id, { onDelete: 'cascade' }),
    contentType: text('content_type').notNull(),
    byteSize: integer('byte_size').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('garden_journal_photos_entry_id_idx').on(t.entryId)],
);

/** The Postgres photo store: each photo's bytes, gone with its row. */
export const journalPhotoBlobs = pgTable('journal_photo_blobs', {
  photoId: uuid('photo_id')
    .primaryKey()
    .references(() => gardenJournalPhotos.id, { onDelete: 'cascade' }),
  data: bytea('data').notNull(),
});

/**
 * Photos deleted from the database, cascades included, whose bytes the photo
 * store still holds; a trigger fills it and the API empties it (an outbox).
 */
export const journalPhotoDeletions = pgTable('journal_photo_deletions', {
  photoId: uuid('photo_id').primaryKey(),
  gardenId: uuid('garden_id').notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }).notNull().defaultNow(),
});
