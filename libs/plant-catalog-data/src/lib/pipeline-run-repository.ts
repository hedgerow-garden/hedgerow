import { and, desc, eq, lt, ne, notInArray, sql } from 'drizzle-orm';
import type {
  CatalogPestDto,
  PipelineMergeDecisionDto,
  PipelineRunDetailDto,
  PipelineRunSourceDto,
  PipelineRunStatus,
  PipelineRunSummaryDto,
  PipelineTriggeredBy,
} from '@hedgerow/shared-types';
import type { PlantUpsertInput } from './plant-repository';
import {
  CatalogCompanionRepository,
  type CatalogCompanionInput,
} from './catalog-companion-repository';
import { CatalogPestRepository } from './catalog-pest-repository';
import { PlantRepository } from './plant-repository';
import { PlantSourceRepository } from './plant-source-repository';
import {
  type AppDatabase,
  catalogPipelineMergeDecisions,
  catalogPipelineRuns,
  catalogPipelineRunSources,
  isUniqueViolation,
} from '@hedgerow/database';

export type PublishPlantInput = PlantUpsertInput & {
  sourceLinks: Array<{ sourceId: string; externalId: string }>;
};

export interface PublishCatalogInput {
  runId: string;
  status: Exclude<PipelineRunStatus, 'running'>;
  errorMessage: string | null;
  plants: PublishPlantInput[];
  deprecateKeys: string[];
  /** Replaces the catalog's companion pairs, but only when plants are written. */
  companions?: CatalogCompanionInput[];
  /** Replaces the catalog's pests, but only when plants are written. */
  pests?: CatalogPestDto[];
  plantsReactivated: number;
  recordsRejected: number;
  sources: PipelineRunSourceDto[];
  merges: PipelineMergeDecisionDto[];
  /** Hash of what this run published, when it succeeded; null otherwise. */
  catalogHash: string | null;
}

/** Run history kept: the latest runs, and anything newer than this many days. */
export const RUN_HISTORY = { keepLatest: 50, keepDays: 90 } as const;

function toSummary(row: {
  id: string;
  status: string;
  triggeredBy: string;
  startedAt: Date;
  finishedAt: Date | null;
  plantsUpserted: number;
  plantsDeprecated: number;
  plantsReactivated: number;
  recordsRejected: number;
  errorMessage: string | null;
}): PipelineRunSummaryDto {
  return {
    id: row.id,
    status: row.status as PipelineRunSummaryDto['status'],
    triggeredBy: row.triggeredBy as PipelineTriggeredBy,
    startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
    plantsUpserted: row.plantsUpserted,
    plantsDeprecated: row.plantsDeprecated,
    plantsReactivated: row.plantsReactivated,
    recordsRejected: row.recordsRejected,
    errorMessage: row.errorMessage,
  };
}

/**
 * Catalog import runs: their state, per-source results, and the published
 * catalog hash. Old runs are pruned.
 */
export class PipelineRunRepository {
  constructor(private readonly db: AppDatabase) {}

  async insertRunning(triggeredBy: PipelineTriggeredBy): Promise<PipelineRunSummaryDto> {
    try {
      const [row] = await this.db
        .insert(catalogPipelineRuns)
        .values({
          triggeredBy,
          status: 'running',
        })
        .returning();
      if (!row) {
        throw new Error('Failed to create pipeline run');
      }
      return toSummary(row);
    } catch (err) {
      if (isUniqueViolation(err)) {
        const conflict = new Error('A pipeline run is already running') as Error & {
          code: string;
        };
        conflict.code = 'CONFLICT';
        throw conflict;
      }
      throw err;
    }
  }

  async getById(id: string): Promise<PipelineRunSummaryDto | null> {
    const [row] = await this.db
      .select()
      .from(catalogPipelineRuns)
      .where(eq(catalogPipelineRuns.id, id))
      .limit(1);
    return row ? toSummary(row) : null;
  }

  async getDetail(id: string): Promise<PipelineRunDetailDto | null> {
    const summary = await this.getById(id);
    if (!summary) return null;
    const sourceRows = await this.db
      .select()
      .from(catalogPipelineRunSources)
      .where(eq(catalogPipelineRunSources.runId, id));
    const mergeRows = await this.db
      .select()
      .from(catalogPipelineMergeDecisions)
      .where(eq(catalogPipelineMergeDecisions.runId, id));
    return {
      ...summary,
      sources: sourceRows.map((row) => ({
        sourceId: row.sourceId,
        status: row.status as PipelineRunSourceDto['status'],
        recordsAccepted: row.recordsAccepted,
        recordsRejected: row.recordsRejected,
        errorMessage: row.errorMessage,
      })),
      merges: mergeRows.map((row) => ({
        varietyKey: row.varietyKey,
        contributingSources: row.contributingSources ?? [],
        fieldWinners: row.fieldWinners ?? {},
      })),
    };
  }

  async list(page: number, pageSize: number) {
    const offset = (page - 1) * pageSize;
    const items = await this.db
      .select()
      .from(catalogPipelineRuns)
      .orderBy(desc(catalogPipelineRuns.startedAt))
      .limit(pageSize)
      .offset(offset);
    const [total] = await this.db
      .select({ value: sql<number>`count(*)::int` })
      .from(catalogPipelineRuns);
    return {
      items: items.map(toSummary),
      page,
      pageSize,
      totalCount: Number(total?.value ?? 0),
    };
  }

  /** The catalog hash of the last successful run, so an identical run can skip writing. */
  async latestPublishedHash(): Promise<string | null> {
    const [row] = await this.db
      .select({ hash: catalogPipelineRuns.catalogHash })
      .from(catalogPipelineRuns)
      .where(eq(catalogPipelineRuns.status, 'succeeded'))
      .orderBy(desc(catalogPipelineRuns.finishedAt))
      .limit(1);
    return row?.hash ?? null;
  }

  /**
   * Delete finished runs that are both older than RUN_HISTORY.keepDays and
   * outside the latest RUN_HISTORY.keepLatest. Their sources and merge
   * decisions go with them (ON DELETE CASCADE). Returns how many runs went.
   */
  async pruneHistory(now = new Date(), db: AppDatabase = this.db): Promise<number> {
    const cutoff = new Date(now.getTime() - RUN_HISTORY.keepDays * 86_400_000);
    const latest = db
      .select({ id: catalogPipelineRuns.id })
      .from(catalogPipelineRuns)
      .orderBy(desc(catalogPipelineRuns.startedAt))
      .limit(RUN_HISTORY.keepLatest);
    const deleted = await db
      .delete(catalogPipelineRuns)
      .where(
        and(
          lt(catalogPipelineRuns.startedAt, cutoff),
          ne(catalogPipelineRuns.status, 'running'),
          notInArray(catalogPipelineRuns.id, latest),
        ),
      )
      .returning({ id: catalogPipelineRuns.id });
    return deleted.length;
  }

  async failStaleRunning(message: string, startedBefore: Date): Promise<number> {
    const rows = await this.db
      .update(catalogPipelineRuns)
      .set({
        status: 'failed',
        finishedAt: new Date(),
        errorMessage: message,
      })
      .where(
        and(
          eq(catalogPipelineRuns.status, 'running'),
          lt(catalogPipelineRuns.startedAt, startedBefore),
        ),
      )
      .returning({ id: catalogPipelineRuns.id });
    return rows.length;
  }

  async markTerminal(
    id: string,
    patch: {
      status: Exclude<PipelineRunStatus, 'running'>;
      errorMessage: string | null;
      plantsUpserted?: number;
      plantsDeprecated?: number;
      plantsReactivated?: number;
      recordsRejected?: number;
    },
  ): Promise<void> {
    await this.db
      .update(catalogPipelineRuns)
      .set({
        status: patch.status,
        finishedAt: new Date(),
        errorMessage: patch.errorMessage,
        plantsUpserted: patch.plantsUpserted ?? 0,
        plantsDeprecated: patch.plantsDeprecated ?? 0,
        plantsReactivated: patch.plantsReactivated ?? 0,
        recordsRejected: patch.recordsRejected ?? 0,
      })
      .where(and(eq(catalogPipelineRuns.id, id), eq(catalogPipelineRuns.status, 'running')));
  }

  async publish(input: PublishCatalogInput): Promise<void> {
    await this.db.transaction(async (tx) => {
      const plantRepo = new PlantRepository(tx);
      const sourceRepo = new PlantSourceRepository(tx);
      for (const plant of input.plants) {
        const row = await plantRepo.upsertByVarietyKey(plant);
        if (!row) continue;
        await sourceRepo.replaceForPlant(row.id, plant.sourceLinks);
      }
      const deprecated = await plantRepo.deprecateByVarietyKeys(input.deprecateKeys);
      // An unchanged run writes no plants and must not wipe the pairs.
      if (input.plants.length > 0) {
        await new CatalogCompanionRepository(tx).replaceAll(input.companions ?? []);
        await new CatalogPestRepository(tx).replaceAll(input.pests ?? []);
      }
      if (input.sources.length > 0) {
        await tx.insert(catalogPipelineRunSources).values(
          input.sources.map((source) => ({
            runId: input.runId,
            sourceId: source.sourceId,
            status: source.status,
            recordsAccepted: source.recordsAccepted,
            recordsRejected: source.recordsRejected,
            errorMessage: source.errorMessage,
          })),
        );
      }
      if (input.merges.length > 0) {
        await tx.insert(catalogPipelineMergeDecisions).values(
          input.merges.map((merge) => ({
            runId: input.runId,
            varietyKey: merge.varietyKey,
            contributingSources: merge.contributingSources,
            fieldWinners: merge.fieldWinners,
          })),
        );
      }
      await tx
        .update(catalogPipelineRuns)
        .set({
          status: input.status,
          finishedAt: new Date(),
          plantsUpserted: input.plants.length,
          plantsDeprecated: deprecated,
          plantsReactivated: input.plantsReactivated,
          recordsRejected: input.recordsRejected,
          errorMessage: input.errorMessage,
          catalogHash: input.catalogHash,
        })
        .where(
          and(eq(catalogPipelineRuns.id, input.runId), eq(catalogPipelineRuns.status, 'running')),
        );
      await this.pruneHistory(new Date(), tx);
    });
  }
}
