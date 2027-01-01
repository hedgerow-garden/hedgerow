import { z } from 'zod';
import { isoDate } from './planting.schemas';
import { gardenRoleSchema } from './garden.schemas';
import { pestSightingSchema } from './pest-sightings';

/** The most photos one journal entry holds. */
export const JOURNAL_PHOTOS_PER_ENTRY = 10;
/** The largest photo the API accepts, in bytes; the web app shrinks photos well below it. */
export const JOURNAL_PHOTO_MAX_BYTES = 5 * 1024 * 1024;

const noteRequired = 'Write a note';
const journalNote = z
  .string({ error: noteRequired })
  .trim()
  .min(1, noteRequired)
  .max(4000, 'A note can be at most 4000 characters');

/** Schema for {@link JournalPhotoDto}. */
export const journalPhotoSchema = z
  .object({ id: z.guid(), contentType: z.string() })
  .meta({ id: 'JournalPhoto', description: 'A photo on a journal entry.' });

/** A photo on a journal entry; its bytes are at `/api/gardens/:id/journal/photos/:photoId`. */
export interface JournalPhotoDto extends z.infer<typeof journalPhotoSchema> {}

/** Schema for {@link JournalEntryDto}. */
export const journalEntrySchema = z
  .object({
    id: z.guid(),
    writtenOn: isoDate,
    note: z.string(),
    /** The bed it is about; null for the whole property, or once the bed is deleted. */
    bedId: z.guid().nullable(),
    bedName: z.string().nullable(),
    /** The planting it is about; null when it is about none, or once the planting is deleted. */
    plantingId: z.guid().nullable(),
    plantingName: z.string().nullable(),
    /** The display name or email of who wrote it; null once that account is deleted. */
    author: z.string().nullable(),
    photos: z.array(journalPhotoSchema),
  })
  .meta({ id: 'JournalEntry', description: 'A dated note on a property, a bed, or a planting.' });

/**
 * A dated note on a property, a bed, or a planting, with its photos.
 *
 * @see ADR 0063
 */
export interface JournalEntryDto extends z.infer<typeof journalEntrySchema> {}

/** Schema for {@link JournalDto}. */
export const journalSchema = z
  .object({
    /** The member's role, so the page offers writing only to those who may. */
    myRole: gardenRoleSchema,
    entries: z.array(journalEntrySchema),
    /** Pest sightings are journal entries too, kept in their own records (ADR 0051). */
    sightings: z.array(pestSightingSchema),
    /**
     * Ask again with `?before=` this day for the page older than this one;
     * `null` when this page reaches the first entry.
     */
    olderBefore: isoDate.nullable(),
  })
  .meta({ id: 'Journal', description: "A page of a property's journal, newest first." });

/**
 * A page of a property's journal: its notes and pest sightings, each newest
 * first, in whole days, at least {@link JOURNAL_PAGE_ENTRIES} notes unless it
 * reaches the first.
 */
export interface JournalDto extends z.infer<typeof journalSchema> {}

/** Schema for {@link JournalEntryCreateDto}. */
export const journalEntryCreateSchema = z
  .object({
    /**
     * The entry's id, chosen by the device, so a note written offline and
     * sent twice is kept once (#542).
     */
    id: z.uuid().optional(),
    writtenOn: isoDate,
    note: journalNote,
    bedId: z.uuid().nullable().optional(),
    plantingId: z.uuid().nullable().optional(),
  })
  .meta({ id: 'JournalEntryCreate', description: 'Writing a journal entry.' });

/** Writing a journal entry; with a planting and no bed, it is about the planting's bed too. */
export interface JournalEntryCreateDto extends z.input<typeof journalEntryCreateSchema> {}

/** Schema for {@link JournalEntryPatchDto}; at least one field. */
export const journalEntryPatchSchema = z
  .object({
    writtenOn: isoDate,
    note: journalNote,
    bedId: z.uuid().nullable(),
    plantingId: z.uuid().nullable(),
  })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, 'Nothing to change')
  .meta({
    id: 'JournalEntryPatch',
    description: "Changing a journal entry's day, note, or subject.",
  });

/** Changing a journal entry's day, note, bed, or planting. */
export interface JournalEntryPatchDto extends z.input<typeof journalEntryPatchSchema> {}

/** Schema for the optional `?bedId=&plantingId=` on the journal. */
export const journalQuerySchema = z.object({
  bedId: z.uuid({ error: 'Bed not found' }).optional(),
  plantingId: z.uuid({ error: 'Planting not found' }).optional(),
  /** Only what was written before this day: the next page, from `olderBefore`. */
  before: isoDate.optional(),
});

/** Notes on one page of the journal at least; a page ends at the end of a day. */
export const JOURNAL_PAGE_ENTRIES = 200;

/** The journal's filters, as parsed. */
export type JournalQuery = z.infer<typeof journalQuerySchema>;
/** Writing a journal entry, as parsed. */
export type JournalEntryCreate = z.infer<typeof journalEntryCreateSchema>;
/** Changing a journal entry, as parsed. */
export type JournalEntryPatch = z.infer<typeof journalEntryPatchSchema>;
