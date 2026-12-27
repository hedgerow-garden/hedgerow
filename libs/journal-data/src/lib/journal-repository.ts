import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { plantName, type JournalEntryDto } from '@hedgerow/shared-types';
import {
  type AppDatabase,
  gardenBeds,
  gardenJournalEntries,
  gardenJournalPhotos,
  gardenPlantings,
  journalPhotoDeletions,
  plants,
  users,
} from '@hedgerow/database';

/**
 * Journal entries and what their photos are (ADR 0063): the
 * `garden_journal_entries` and `garden_journal_photos` tables, and the outbox
 * of deleted photos whose bytes the photo store still holds.
 */
export class JournalRepository {
  constructor(private readonly db: AppDatabase) {}

  /** The property's entries with their photos, newest day first. */
  async listEntries(
    gardenId: string,
    filter: { bedId?: string; plantingId?: string } = {},
  ): Promise<JournalEntryDto[]> {
    const where: SQL[] = [eq(gardenJournalEntries.gardenId, gardenId)];
    if (filter.bedId) where.push(eq(gardenJournalEntries.bedId, filter.bedId));
    if (filter.plantingId) where.push(eq(gardenJournalEntries.plantingId, filter.plantingId));
    return this.entries(and(...where));
  }

  async getEntry(gardenId: string, id: string): Promise<JournalEntryDto | null> {
    const [entry] = await this.entries(
      and(eq(gardenJournalEntries.gardenId, gardenId), eq(gardenJournalEntries.id, id)),
    );
    return entry ?? null;
  }

  async insertEntry(input: {
    gardenId: string;
    bedId: string | null;
    plantingId: string | null;
    writtenOn: string;
    note: string;
    authorId: string;
  }): Promise<string> {
    const id = randomUUID();
    await this.db.insert(gardenJournalEntries).values({ ...input, id });
    return id;
  }

  async updateEntry(
    gardenId: string,
    id: string,
    patch: { writtenOn?: string; note?: string; bedId?: string | null; plantingId?: string | null },
  ): Promise<void> {
    await this.db
      .update(gardenJournalEntries)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(gardenJournalEntries.gardenId, gardenId), eq(gardenJournalEntries.id, id)));
  }

  /** Deletes an entry; its photos' rows go with it, and the trigger notes their bytes for deletion. */
  async deleteEntry(gardenId: string, id: string): Promise<void> {
    await this.db
      .delete(gardenJournalEntries)
      .where(and(eq(gardenJournalEntries.gardenId, gardenId), eq(gardenJournalEntries.id, id)));
  }

  async insertPhoto(input: {
    entryId: string;
    gardenId: string;
    contentType: string;
    byteSize: number;
  }): Promise<string> {
    const id = randomUUID();
    await this.db.insert(gardenJournalPhotos).values({ ...input, id });
    return id;
  }

  async getPhoto(
    gardenId: string,
    photoId: string,
  ): Promise<{ id: string; contentType: string } | null> {
    const [row] = await this.db
      .select({ id: gardenJournalPhotos.id, contentType: gardenJournalPhotos.contentType })
      .from(gardenJournalPhotos)
      .where(and(eq(gardenJournalPhotos.gardenId, gardenId), eq(gardenJournalPhotos.id, photoId)))
      .limit(1);
    return row ?? null;
  }

  async deletePhoto(gardenId: string, photoId: string): Promise<void> {
    await this.db
      .delete(gardenJournalPhotos)
      .where(and(eq(gardenJournalPhotos.gardenId, gardenId), eq(gardenJournalPhotos.id, photoId)));
  }

  /**
   * Deleted photos whose bytes are still to delete from the photo store, oldest first.
   *
   * @param limit - How many at most, so one sweep stays short.
   */
  async pendingDeletions(limit: number): Promise<Array<{ photoId: string; gardenId: string }>> {
    return this.db
      .select({ photoId: journalPhotoDeletions.photoId, gardenId: journalPhotoDeletions.gardenId })
      .from(journalPhotoDeletions)
      .orderBy(journalPhotoDeletions.deletedAt)
      .limit(limit);
  }

  /** Forgets deletions the photo store has carried out. */
  async clearDeletions(photoIds: string[]): Promise<void> {
    if (photoIds.length === 0) return;
    await this.db
      .delete(journalPhotoDeletions)
      .where(inArray(journalPhotoDeletions.photoId, photoIds));
  }

  private async entries(where: SQL | undefined): Promise<JournalEntryDto[]> {
    const rows = await this.db
      .select({
        id: gardenJournalEntries.id,
        writtenOn: gardenJournalEntries.writtenOn,
        note: gardenJournalEntries.note,
        bedId: gardenJournalEntries.bedId,
        bedName: gardenBeds.name,
        plantingId: gardenJournalEntries.plantingId,
        commonName: plants.commonName,
        cultivar: plants.cultivar,
        author: sql<string | null>`coalesce(${users.displayName}, ${users.email})`,
      })
      .from(gardenJournalEntries)
      .leftJoin(gardenBeds, eq(gardenJournalEntries.bedId, gardenBeds.id))
      .leftJoin(gardenPlantings, eq(gardenJournalEntries.plantingId, gardenPlantings.id))
      .leftJoin(plants, eq(gardenPlantings.plantId, plants.id))
      .leftJoin(users, eq(gardenJournalEntries.authorId, users.id))
      .where(where)
      .orderBy(desc(gardenJournalEntries.writtenOn), desc(gardenJournalEntries.createdAt));
    // ponytail: every entry of a property in one list; page it (by day) if a
    // household's journal grows past a few thousand entries.
    const photos = rows.length
      ? await this.db
          .select({
            id: gardenJournalPhotos.id,
            entryId: gardenJournalPhotos.entryId,
            contentType: gardenJournalPhotos.contentType,
          })
          .from(gardenJournalPhotos)
          .where(
            inArray(
              gardenJournalPhotos.entryId,
              rows.map((r) => r.id),
            ),
          )
          .orderBy(gardenJournalPhotos.createdAt, gardenJournalPhotos.id)
      : [];
    const byEntry = new Map<string, typeof photos>();
    for (const p of photos) byEntry.set(p.entryId, [...(byEntry.get(p.entryId) ?? []), p]);
    return rows.map(({ commonName, cultivar, ...row }) => ({
      ...row,
      plantingName: commonName ? plantName({ commonName, cultivar }) : null,
      photos: (byEntry.get(row.id) ?? []).map(({ id, contentType }) => ({ id, contentType })),
    }));
  }
}
