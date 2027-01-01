import { randomUUID } from 'node:crypto';
import { and, desc, eq, gte, inArray, lt, sql, type SQL } from 'drizzle-orm';
import { plantName, type JournalEntryDto } from '@hedgerow/shared-types';
import {
  type AppDatabase,
  gardenBeds,
  gardenJournalEntries,
  gardenJournalPhotos,
  gardenPlantings,
  gardenVarieties,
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

  /**
   * A page of the property's entries with their photos, newest day first: at
   * least `pageEntries` of them before `filter.before`, to the end of the day
   * the last one is on.
   *
   * @returns `olderBefore`, the day the next page starts before; `null` when
   *   this page reaches the first entry.
   */
  async listEntries(
    gardenId: string,
    filter: { bedId?: string; plantingId?: string; before?: string },
    pageEntries: number,
  ): Promise<{ entries: JournalEntryDto[]; olderBefore: string | null }> {
    const where: SQL[] = [eq(gardenJournalEntries.gardenId, gardenId)];
    if (filter.bedId) where.push(eq(gardenJournalEntries.bedId, filter.bedId));
    if (filter.plantingId) where.push(eq(gardenJournalEntries.plantingId, filter.plantingId));
    if (filter.before) where.push(lt(gardenJournalEntries.writtenOn, filter.before));
    // The day of the page's last entry: the page takes all of that day.
    const [last] = await this.db
      .select({ day: gardenJournalEntries.writtenOn })
      .from(gardenJournalEntries)
      .where(and(...where))
      .orderBy(desc(gardenJournalEntries.writtenOn))
      .offset(pageEntries - 1)
      .limit(1);
    if (!last) return { entries: await this.entries(and(...where)), olderBefore: null };
    const [older] = await this.db
      .select({ id: gardenJournalEntries.id })
      .from(gardenJournalEntries)
      .where(and(...where, lt(gardenJournalEntries.writtenOn, last.day)))
      .limit(1);
    return {
      entries: await this.entries(and(...where, gte(gardenJournalEntries.writtenOn, last.day))),
      olderBefore: older ? last.day : null,
    };
  }

  async getEntry(gardenId: string, id: string): Promise<JournalEntryDto | null> {
    const [entry] = await this.entries(
      and(eq(gardenJournalEntries.gardenId, gardenId), eq(gardenJournalEntries.id, id)),
    );
    return entry ?? null;
  }

  async insertEntry(input: {
    id?: string;
    gardenId: string;
    bedId: string | null;
    plantingId: string | null;
    writtenOn: string;
    note: string;
    authorId: string;
  }): Promise<string | null> {
    const id = input.id ?? randomUUID();
    const rows = await this.db
      .insert(gardenJournalEntries)
      .values({ ...input, id })
      .onConflictDoNothing({ target: gardenJournalEntries.id })
      .returning({ id: gardenJournalEntries.id });
    return rows.length ? id : null;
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
        // The property's own variety's name, else the catalog plant's (#308).
        cultivar: sql<string | null>`coalesce(${gardenVarieties.name}, ${plants.cultivar})`,
        author: sql<string | null>`coalesce(${users.displayName}, ${users.email})`,
      })
      .from(gardenJournalEntries)
      .leftJoin(gardenBeds, eq(gardenJournalEntries.bedId, gardenBeds.id))
      .leftJoin(gardenPlantings, eq(gardenJournalEntries.plantingId, gardenPlantings.id))
      .leftJoin(plants, eq(gardenPlantings.plantId, plants.id))
      .leftJoin(gardenVarieties, eq(gardenPlantings.varietyId, gardenVarieties.id))
      .leftJoin(users, eq(gardenJournalEntries.authorId, users.id))
      .where(where)
      .orderBy(desc(gardenJournalEntries.writtenOn), desc(gardenJournalEntries.createdAt));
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
