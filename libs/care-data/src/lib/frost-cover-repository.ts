import { and, eq, gte } from 'drizzle-orm';
import { type AppDatabase, gardenBeds, gardenFrostCovers } from '@hedgerow/database';

/** Beds covered against a frost night (ADR 0032): the `garden_frost_covers` table. */
export class FrostCoverRepository {
  constructor(private readonly db: AppDatabase) {}

  /** Covering twice is the same as once. */
  async cover(bedId: string, day: string): Promise<void> {
    await this.db.insert(gardenFrostCovers).values({ bedId, coveredOn: day }).onConflictDoNothing();
  }

  async uncover(bedId: string, day: string): Promise<void> {
    await this.db
      .delete(gardenFrostCovers)
      .where(and(eq(gardenFrostCovers.bedId, bedId), eq(gardenFrostCovers.coveredOn, day)));
  }

  /** A property's beds covered for `from` or a later night. */
  async listForGarden(
    gardenId: string,
    from: string,
  ): Promise<Array<{ bedId: string; coveredOn: string }>> {
    return this.db
      .select({ bedId: gardenFrostCovers.bedId, coveredOn: gardenFrostCovers.coveredOn })
      .from(gardenFrostCovers)
      .innerJoin(gardenBeds, eq(gardenFrostCovers.bedId, gardenBeds.id))
      .where(and(eq(gardenBeds.gardenId, gardenId), gte(gardenFrostCovers.coveredOn, from)));
  }
}
