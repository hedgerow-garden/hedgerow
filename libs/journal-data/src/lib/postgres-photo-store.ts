import { eq, inArray } from 'drizzle-orm';
import { type AppDatabase, journalPhotoBlobs } from '@hedgerow/database';

/**
 * Photos' bytes in Postgres, the default photo store (ADR 0063): one row per
 * photo, deleted with the photo's own row, so the database backup holds them.
 */
export class PostgresPhotoStore {
  constructor(private readonly db: AppDatabase) {}

  async put(_gardenId: string, photoId: string, bytes: Uint8Array): Promise<void> {
    await this.db
      .insert(journalPhotoBlobs)
      .values({ photoId, data: Buffer.from(bytes) })
      .onConflictDoUpdate({ target: journalPhotoBlobs.photoId, set: { data: Buffer.from(bytes) } });
  }

  async get(_gardenId: string, photoId: string): Promise<Uint8Array | null> {
    const [row] = await this.db
      .select({ data: journalPhotoBlobs.data })
      .from(journalPhotoBlobs)
      .where(eq(journalPhotoBlobs.photoId, photoId))
      .limit(1);
    return row ? new Uint8Array(row.data) : null;
  }

  /** Bytes go with their photo's row already; this only catches any left behind. */
  async remove(photos: ReadonlyArray<{ gardenId: string; photoId: string }>): Promise<void> {
    if (photos.length === 0) return;
    await this.db.delete(journalPhotoBlobs).where(
      inArray(
        journalPhotoBlobs.photoId,
        photos.map((p) => p.photoId),
      ),
    );
  }
}
