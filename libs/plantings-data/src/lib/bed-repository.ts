import { and, asc, eq } from 'drizzle-orm';
import { type AppDatabase, gardenBeds, returnedRow } from '@hedgerow/database';

/** A property's beds: their names, site, area, and shape on the plan. */
export class BedRepository {
  constructor(private readonly db: AppDatabase) {}

  async listByGarden(gardenId: string) {
    return this.db
      .select()
      .from(gardenBeds)
      .where(eq(gardenBeds.gardenId, gardenId))
      .orderBy(asc(gardenBeds.name));
  }

  async getById(id: string) {
    const [row] = await this.db.select().from(gardenBeds).where(eq(gardenBeds.id, id)).limit(1);
    return row ?? null;
  }

  async getInGarden(gardenId: string, id: string) {
    const [row] = await this.db
      .select()
      .from(gardenBeds)
      .where(and(eq(gardenBeds.gardenId, gardenId), eq(gardenBeds.id, id)))
      .limit(1);
    return row ?? null;
  }

  /**
   * Chooses who looks after a bed (#306).
   *
   * @param userId - A member, or `null` for the whole household.
   * @returns False when the property has no such bed.
   */
  async setAssignee(gardenId: string, bedId: string, userId: string | null): Promise<boolean> {
    const rows = await this.db
      .update(gardenBeds)
      .set({ assigneeId: userId })
      .where(and(eq(gardenBeds.gardenId, gardenId), eq(gardenBeds.id, bedId)))
      .returning({ id: gardenBeds.id });
    return rows.length > 0;
  }

  async findByNormalizedName(gardenId: string, nameNormalized: string) {
    const [row] = await this.db
      .select()
      .from(gardenBeds)
      .where(and(eq(gardenBeds.gardenId, gardenId), eq(gardenBeds.nameNormalized, nameNormalized)))
      .limit(1);
    return row ?? null;
  }

  async insert(input: {
    id?: string;
    gardenId: string;
    name: string;
    nameNormalized: string;
    originXInches: number;
    originYInches: number;
    lengthInches: number;
    widthInches: number;
    orientation?: number;
    sun?: string | null;
    areaId: string;
    site?: string;
    station?: string | null;
    mulch?: string;
  }) {
    const row = returnedRow(
      await this.db
        .insert(gardenBeds)
        .values({
          id: input.id,
          gardenId: input.gardenId,
          name: input.name,
          nameNormalized: input.nameNormalized,
          originXInches: input.originXInches,
          originYInches: input.originYInches,
          lengthInches: input.lengthInches,
          widthInches: input.widthInches,
          orientation: input.orientation ?? 0,
          sun: input.sun ?? null,
          areaId: input.areaId,
          ...(input.site ? { site: input.site } : {}),
          ...(input.station ? { station: input.station } : {}),
          ...(input.mulch ? { mulch: input.mulch } : {}),
        })
        .returning(),
    );
    return row;
  }

  async rename(gardenId: string, id: string, name: string, nameNormalized: string) {
    const [row] = await this.db
      .update(gardenBeds)
      .set({ name, nameNormalized, updatedAt: new Date() })
      .where(and(eq(gardenBeds.gardenId, gardenId), eq(gardenBeds.id, id)))
      .returning();
    return row ?? null;
  }

  async setSite(
    gardenId: string,
    id: string,
    patch: { sun?: string | null; site?: string; mulch?: string },
  ) {
    const [row] = await this.db
      .update(gardenBeds)
      .set({
        updatedAt: new Date(),
        ...(patch.sun !== undefined ? { sun: patch.sun } : {}),
        ...(patch.site !== undefined ? { site: patch.site } : {}),
        ...(patch.mulch !== undefined ? { mulch: patch.mulch } : {}),
      })
      .where(and(eq(gardenBeds.gardenId, gardenId), eq(gardenBeds.id, id)))
      .returning();
    return row ?? null;
  }

  /** Moves a bed to another area; its station follows the area's kind. */
  async setArea(gardenId: string, id: string, areaId: string, station: string | null) {
    const [row] = await this.db
      .update(gardenBeds)
      .set({ areaId, station, updatedAt: new Date() })
      .where(and(eq(gardenBeds.gardenId, gardenId), eq(gardenBeds.id, id)))
      .returning();
    return row ?? null;
  }

  async setGeometry(
    gardenId: string,
    id: string,
    geometry: {
      originXInches: number;
      originYInches: number;
      lengthInches: number;
      widthInches: number;
      orientation: number;
    },
  ) {
    const [row] = await this.db
      .update(gardenBeds)
      .set({
        originXInches: geometry.originXInches,
        originYInches: geometry.originYInches,
        lengthInches: geometry.lengthInches,
        widthInches: geometry.widthInches,
        orientation: geometry.orientation,
        updatedAt: new Date(),
      })
      .where(and(eq(gardenBeds.gardenId, gardenId), eq(gardenBeds.id, id)))
      .returning();
    return row ?? null;
  }

  async clearGeometry(gardenId: string, id: string) {
    const [row] = await this.db
      .update(gardenBeds)
      .set({
        originXInches: null,
        originYInches: null,
        lengthInches: null,
        widthInches: null,
        orientation: 0,
        updatedAt: new Date(),
      })
      .where(and(eq(gardenBeds.gardenId, gardenId), eq(gardenBeds.id, id)))
      .returning();
    return row ?? null;
  }

  async delete(gardenId: string, id: string): Promise<boolean> {
    const deleted = await this.db
      .delete(gardenBeds)
      .where(and(eq(gardenBeds.gardenId, gardenId), eq(gardenBeds.id, id)))
      .returning({ id: gardenBeds.id });
    return deleted.length > 0;
  }
}
