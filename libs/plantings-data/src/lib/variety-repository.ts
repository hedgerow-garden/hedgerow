import { and, asc, eq } from 'drizzle-orm';
import {
  type AppDatabase,
  gardenVarieties,
  isForeignKeyViolation,
  isUniqueViolation,
  plants,
} from '@hedgerow/database';

/** A variety's name, note, and days to maturity, as stored. */
export interface VarietyValues {
  name: string;
  nameNormalized: string;
  note: string | null;
  daysToMaturity: number | null;
}

/** A property's own varieties of catalog plants (#308). */
export class VarietyRepository {
  constructor(private readonly db: AppDatabase) {}

  private select() {
    return this.db
      .select({
        id: gardenVarieties.id,
        plantId: gardenVarieties.plantId,
        commonName: plants.commonName,
        cultivar: plants.cultivar,
        name: gardenVarieties.name,
        note: gardenVarieties.note,
        daysToMaturity: gardenVarieties.daysToMaturity,
      })
      .from(gardenVarieties)
      .innerJoin(plants, eq(gardenVarieties.plantId, plants.id));
  }

  /** The property's varieties, A to Z by plant, then by name. */
  async list(gardenId: string) {
    return this.select()
      .where(eq(gardenVarieties.gardenId, gardenId))
      .orderBy(asc(plants.commonName), asc(plants.cultivar), asc(gardenVarieties.nameNormalized));
  }

  /** @returns `null` when the property has no such variety. */
  async get(gardenId: string, id: string) {
    const [row] = await this.select().where(
      and(eq(gardenVarieties.gardenId, gardenId), eq(gardenVarieties.id, id)),
    );
    return row ?? null;
  }

  /** @returns `null` when the property already has a variety of the plant by that name. */
  async insert(input: VarietyValues & { gardenId: string; plantId: string }) {
    const [row] = await this.db
      .insert(gardenVarieties)
      .values(input)
      .onConflictDoNothing({
        target: [gardenVarieties.gardenId, gardenVarieties.plantId, gardenVarieties.nameNormalized],
      })
      .returning({ id: gardenVarieties.id });
    return row?.id ?? null;
  }

  /** @returns `false` when the new name is another variety's of the same plant. */
  async update(gardenId: string, id: string, patch: Partial<VarietyValues>): Promise<boolean> {
    try {
      await this.db
        .update(gardenVarieties)
        .set({ ...patch, updatedAt: new Date() })
        .where(and(eq(gardenVarieties.gardenId, gardenId), eq(gardenVarieties.id, id)));
      return true;
    } catch (err) {
      if (isUniqueViolation(err)) return false;
      throw err;
    }
  }

  /**
   * The foreign keys from plantings and seed packets decide, so a planting
   * added while this runs cannot be left naming a variety that is gone.
   *
   * @returns `false` when a planting or seed packet still uses it.
   */
  async delete(gardenId: string, id: string): Promise<boolean> {
    try {
      await this.db
        .delete(gardenVarieties)
        .where(and(eq(gardenVarieties.gardenId, gardenId), eq(gardenVarieties.id, id)));
      return true;
    } catch (err) {
      if (isForeignKeyViolation(err)) return false;
      throw err;
    }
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
