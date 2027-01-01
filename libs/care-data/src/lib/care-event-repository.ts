import { and, desc, eq, gte, sql } from 'drizzle-orm';
import type { CareAction, CareKind, DoneTaskDto } from '@hedgerow/shared-types';
import {
  type AppDatabase,
  gardenBeds,
  gardenCareEvents,
  gardenIgnoredPests,
  gardenPlantings,
  gardenScoutEvents,
  plants,
  users,
} from '@hedgerow/database';

/**
 * What was done for a care task (done or dismissed), the weekly Scout tasks,
 * and the pests a property ignores.
 */
export class CareEventRepository {
  constructor(private readonly db: AppDatabase) {}

  async listForGarden(
    gardenId: string,
  ): Promise<
    Array<{ plantingId: string; kind: CareKind; occurrenceOn: string; recordedOn: string }>
  > {
    const rows = await this.db
      .select({
        plantingId: gardenCareEvents.plantingId,
        kind: gardenCareEvents.kind,
        occurrenceOn: gardenCareEvents.occurrenceOn,
        updatedAt: gardenCareEvents.updatedAt,
      })
      .from(gardenCareEvents)
      .innerJoin(gardenPlantings, eq(gardenCareEvents.plantingId, gardenPlantings.id))
      .where(eq(gardenPlantings.gardenId, gardenId));

    return rows.map((row) => ({
      plantingId: row.plantingId,
      kind: row.kind as CareKind,
      occurrenceOn: row.occurrenceOn,
      // The day it was done (UTC), which the water balance counts from.
      recordedOn: row.updatedAt.toISOString().slice(0, 10),
    }));
  }

  /** Records what was done with one task; `doneBy` is left out by callers that record no one. */
  async upsertEvent({
    plantingId,
    kind,
    occurrenceOn,
    action,
    doneBy = null,
  }: {
    plantingId: string;
    kind: CareKind;
    occurrenceOn: string;
    action: CareAction;
    doneBy?: string | null;
  }) {
    await this.db
      .insert(gardenCareEvents)
      .values({ plantingId, kind, occurrenceOn, action, doneBy, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: [gardenCareEvents.plantingId, gardenCareEvents.kind, gardenCareEvents.occurrenceOn],
        set: { action, doneBy, updatedAt: new Date() },
      });
  }

  async deleteEvent(plantingId: string, kind: CareKind, occurrenceOn: string) {
    await this.db
      .delete(gardenCareEvents)
      .where(
        and(
          eq(gardenCareEvents.plantingId, plantingId),
          eq(gardenCareEvents.kind, kind),
          eq(gardenCareEvents.occurrenceOn, occurrenceOn),
        ),
      );
  }

  /**
   * The beds' Scout tasks done or dismissed in a property.
   *
   * @see ADR 0046
   */
  async listScoutsForGarden(
    gardenId: string,
  ): Promise<Array<{ bedId: string; occurrenceOn: string }>> {
    return this.db
      .select({ bedId: gardenScoutEvents.bedId, occurrenceOn: gardenScoutEvents.occurrenceOn })
      .from(gardenScoutEvents)
      .innerJoin(gardenBeds, eq(gardenScoutEvents.bedId, gardenBeds.id))
      .where(eq(gardenBeds.gardenId, gardenId));
  }

  async upsertScout(
    bedId: string,
    occurrenceOn: string,
    action: CareAction,
    doneBy: string | null = null,
  ) {
    await this.db
      .insert(gardenScoutEvents)
      .values({ bedId, occurrenceOn, action, doneBy, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: [gardenScoutEvents.bedId, gardenScoutEvents.occurrenceOn],
        set: { action, doneBy, updatedAt: new Date() },
      });
  }

  /**
   * A property's tasks completed on `since` (UTC) or later, newest first, with
   * the member who did each by name (#306). Dismissed tasks are left out.
   *
   * @param limit - The most tasks to return, the newest.
   */
  async listDone(gardenId: string, since: string, limit: number): Promise<DoneTaskDto[]> {
    const from = new Date(`${since}T00:00:00Z`);
    const doer = sql<string | null>`coalesce(${users.displayName}, ${users.email})`;
    const [care, scouts] = await Promise.all([
      this.db
        .select({
          kind: gardenCareEvents.kind,
          commonName: plants.commonName,
          bedName: gardenBeds.name,
          at: gardenCareEvents.updatedAt,
          doneBy: doer,
        })
        .from(gardenCareEvents)
        .innerJoin(gardenPlantings, eq(gardenCareEvents.plantingId, gardenPlantings.id))
        .innerJoin(plants, eq(gardenPlantings.plantId, plants.id))
        .leftJoin(gardenBeds, eq(gardenPlantings.bedId, gardenBeds.id))
        .leftJoin(users, eq(gardenCareEvents.doneBy, users.id))
        .where(
          and(
            eq(gardenPlantings.gardenId, gardenId),
            eq(gardenCareEvents.action, 'completed'),
            gte(gardenCareEvents.updatedAt, from),
          ),
        )
        .orderBy(desc(gardenCareEvents.updatedAt))
        .limit(limit),
      this.db
        .select({
          bedName: gardenBeds.name,
          at: gardenScoutEvents.updatedAt,
          doneBy: doer,
        })
        .from(gardenScoutEvents)
        .innerJoin(gardenBeds, eq(gardenScoutEvents.bedId, gardenBeds.id))
        .leftJoin(users, eq(gardenScoutEvents.doneBy, users.id))
        .where(
          and(
            eq(gardenBeds.gardenId, gardenId),
            eq(gardenScoutEvents.action, 'completed'),
            gte(gardenScoutEvents.updatedAt, from),
          ),
        )
        .orderBy(desc(gardenScoutEvents.updatedAt))
        .limit(limit),
    ]);
    // Each query brings its newest `limit`, so the newest `limit` of both are here.
    return [
      ...care.map((row) => ({ ...row, kind: row.kind as CareKind })),
      ...scouts.map((row) => ({ ...row, kind: 'scout' as const, commonName: null })),
    ]
      .sort((a, b) => b.at.getTime() - a.at.getTime())
      .slice(0, limit)
      .map(({ at, ...row }) => ({ ...row, doneOn: at.toISOString().slice(0, 10) }));
  }

  async deleteScout(bedId: string, occurrenceOn: string) {
    await this.db
      .delete(gardenScoutEvents)
      .where(
        and(eq(gardenScoutEvents.bedId, bedId), eq(gardenScoutEvents.occurrenceOn, occurrenceOn)),
      );
  }

  /**
   * Pests marked not a problem at this property.
   *
   * @see ADR 0047
   */
  async listIgnoredPests(gardenId: string): Promise<string[]> {
    const rows = await this.db
      .select({ pestId: gardenIgnoredPests.pestId })
      .from(gardenIgnoredPests)
      .where(eq(gardenIgnoredPests.gardenId, gardenId));
    return rows.map((r) => r.pestId);
  }

  async ignorePest(gardenId: string, pestId: string) {
    await this.db.insert(gardenIgnoredPests).values({ gardenId, pestId }).onConflictDoNothing();
  }

  async restorePest(gardenId: string, pestId: string) {
    await this.db
      .delete(gardenIgnoredPests)
      .where(and(eq(gardenIgnoredPests.gardenId, gardenId), eq(gardenIgnoredPests.pestId, pestId)));
  }
}
