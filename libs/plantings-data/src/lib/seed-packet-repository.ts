import { and, asc, eq, sql } from 'drizzle-orm';
import {
  type AppDatabase,
  gardenSeedPackets,
  gardenVarieties,
  plants,
  returnedRow,
} from '@hedgerow/database';

/** A packet's year, amount, and note, as stored. */
export interface SeedPacketValues {
  varietyId?: string | null;
  packedForYear: number | null;
  grams: number | null;
  seeds: number | null;
  note: string | null;
}

/** A property's seed packets (#307). */
export class SeedPacketRepository {
  constructor(private readonly db: AppDatabase) {}

  private select() {
    return this.db
      .select({
        id: gardenSeedPackets.id,
        plantId: gardenSeedPackets.plantId,
        varietyId: gardenSeedPackets.varietyId,
        commonName: plants.commonName,
        cultivar: sql<string | null>`coalesce(${gardenVarieties.name}, ${plants.cultivar})`,
        packedForYear: gardenSeedPackets.packedForYear,
        grams: gardenSeedPackets.grams,
        seeds: gardenSeedPackets.seeds,
        note: gardenSeedPackets.note,
        viabilityYears: plants.seedViabilityYears,
      })
      .from(gardenSeedPackets)
      .innerJoin(plants, eq(gardenSeedPackets.plantId, plants.id))
      .leftJoin(gardenVarieties, eq(gardenSeedPackets.varietyId, gardenVarieties.id));
  }

  /** The property's packets, A to Z by plant, oldest packet first for each. */
  async list(gardenId: string) {
    return this.select()
      .where(eq(gardenSeedPackets.gardenId, gardenId))
      .orderBy(
        asc(plants.commonName),
        asc(plants.cultivar),
        asc(gardenVarieties.nameNormalized),
        asc(gardenSeedPackets.packedForYear),
        asc(gardenSeedPackets.createdAt),
      );
  }

  /** @returns `null` when the property has no such packet. */
  async get(gardenId: string, id: string) {
    const [row] = await this.select().where(
      and(eq(gardenSeedPackets.gardenId, gardenId), eq(gardenSeedPackets.id, id)),
    );
    return row ?? null;
  }

  async insert(input: SeedPacketValues & { gardenId: string; plantId: string }): Promise<string> {
    const row = returnedRow(
      await this.db.insert(gardenSeedPackets).values(input).returning({ id: gardenSeedPackets.id }),
    );
    return row.id;
  }

  async update(gardenId: string, id: string, patch: Partial<SeedPacketValues>) {
    await this.db
      .update(gardenSeedPackets)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(gardenSeedPackets.gardenId, gardenId), eq(gardenSeedPackets.id, id)));
  }

  async delete(gardenId: string, id: string) {
    await this.db
      .delete(gardenSeedPackets)
      .where(and(eq(gardenSeedPackets.gardenId, gardenId), eq(gardenSeedPackets.id, id)));
  }

  /** Whether the catalog has the plant. */
  async plantExists(plantId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: plants.id })
      .from(plants)
      .where(eq(plants.id, plantId))
      .limit(1);
    return row !== undefined;
  }
}
