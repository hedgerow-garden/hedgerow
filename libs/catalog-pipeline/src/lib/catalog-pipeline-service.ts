import { createHash } from 'node:crypto';
import type {
  PlantDataProvider,
  ProviderCompanion,
  ProviderPest,
  ProviderPlant,
} from '@hedgerow/plant-provider';
import type {
  PipelineMergeDecisionDto,
  PipelineRunSourceDto,
  PipelineRunStatus,
  PipelineRunSummaryDto,
  PipelineTriggeredBy,
} from '@hedgerow/shared-types';
import { PIPELINE_ERRORS } from './domain-error';
import { fetchAllFromProvider } from './fetch-all';
import { mergeCatalogRecords, varietiesToDeprecate, type MergedPlant } from './merge';

/**
 * A plant as a run publishes it: one catalog row, by variety key, with the
 * sources it came from. Ports are this library's own (ADR 0057).
 */
export type PublishedPlant = Pick<
  MergedPlant,
  | 'varietyKey'
  | 'commonName'
  | 'species'
  | 'cultivar'
  | 'plantType'
  | 'zoneMin'
  | 'zoneMax'
  | 'sunRequirements'
  | 'waterNeeds'
  | 'daysToMaturity'
  | 'spacingInches'
  | 'provider'
  | 'providerExternalId'
  | 'sourceLinks'
> &
  Partial<
    Pick<
      MergedPlant,
      | 'waterIntervalDays'
      | 'fertilizeIntervalDays'
      | 'growingGuidance'
      | 'rootstockSpacingInches'
      | 'namedRootstocks'
      | 'rootstockCropCoefficients'
      | 'rootstockGrowth'
      | 'sowingTemperature'
      | 'soilPh'
      | 'seeding'
      | 'cropCoefficients'
      | 'family'
      | 'cropId'
      | 'frostTolerance'
      | 'perennial'
      | 'retirement'
    >
  >;

export interface PipelineRunPort {
  insertRunning(triggeredBy: PipelineTriggeredBy): Promise<PipelineRunSummaryDto>;
  getById(id: string): Promise<PipelineRunSummaryDto | null>;
  /** Marks every run still running that started before `startedBefore` as failed; returns how many. */
  failStaleRunning(message: string, startedBefore: Date): Promise<number>;
  /** Hash of the catalog the last successful run published. */
  latestPublishedHash(): Promise<string | null>;
  markTerminal(
    id: string,
    patch: {
      status: Exclude<PipelineRunStatus, 'running'>;
      errorMessage: string | null;
      plantsUpserted?: number;
      plantsDeprecated?: number;
      plantsReactivated?: number;
      recordsRejected?: number;
    },
  ): Promise<void>;
  publish(input: {
    runId: string;
    status: Exclude<PipelineRunStatus, 'running'>;
    errorMessage: string | null;
    plants: PublishedPlant[];
    deprecateKeys: string[];
    /** Replaces every catalog companion pair; written only with the plants. */
    companions: ProviderCompanion[];
    /** Replaces every catalog pest; written only with the plants. */
    pests: ProviderPest[];
    plantsReactivated: number;
    recordsRejected: number;
    sources: PipelineRunSourceDto[];
    merges: PipelineMergeDecisionDto[];
    catalogHash: string | null;
  }): Promise<void>;
}

export interface PipelineCatalogPort {
  listSnapshots(): Promise<Array<{ id: string; varietyKey: string; status: string }>>;
  listSourceLinks(): Promise<Array<{ plantId: string; sourceId: string; externalId: string }>>;
}

const STALE_MESSAGE = 'Pipeline run did not finish (process restart)';
/**
 * An import takes seconds. A run still running after this long was left by a
 * process that stopped; a younger one may belong to another live API process.
 */
const STALE_AFTER_MS = 30 * 60_000;

/**
 * A source's error as it is stored on a pipeline run: keys and bearer tokens
 * redacted, at most 500 characters.
 */
export function sanitizeErrorMessage(err: unknown): string {
  let msg = err instanceof Error ? err.message : 'Source failed';
  msg = msg.replace(/api[_-]?key[=:]\s*\S+/gi, 'api_key=[redacted]');
  msg = msg.replace(/Bearer\s+\S+/gi, 'Bearer [redacted]');
  if (msg.length > 500) msg = msg.slice(0, 500);
  return msg;
}

/**
 * Runs the catalog import: reads each source through the provider abstraction,
 * merges, and publishes the result only when it changed (by hash). One run at a
 * time; starting one first marks failed any run left running for 30 minutes.
 */
export class CatalogPipelineService {
  /** `sources` in merge order: a later source's values win. The app registers one, the dataset. */
  constructor(
    private readonly runs: PipelineRunPort,
    private readonly catalog: PipelineCatalogPort,
    private readonly sources: PlantDataProvider[],
  ) {}

  /**
   * Starts a run.
   * @throws CONFLICT when another run started less than 30 minutes ago is still running.
   */
  async start(triggeredBy: PipelineTriggeredBy = 'operator'): Promise<PipelineRunSummaryDto> {
    await this.runs.failStaleRunning(STALE_MESSAGE, new Date(Date.now() - STALE_AFTER_MS));
    try {
      return await this.runs.insertRunning(triggeredBy);
    } catch (err) {
      if (
        err &&
        typeof err === 'object' &&
        'code' in err &&
        (err as { code: string }).code === 'CONFLICT'
      ) {
        throw PIPELINE_ERRORS.alreadyRunning();
      }
      throw err;
    }
  }

  async runAndWait(triggeredBy: PipelineTriggeredBy = 'operator'): Promise<PipelineRunSummaryDto> {
    const run = await this.start(triggeredBy);
    return this.executeRun(run.id);
  }

  async executeRun(runId: string): Promise<PipelineRunSummaryDto> {
    const existing = await this.runs.getById(runId);
    if (!existing) throw PIPELINE_ERRORS.runNotFound();
    try {
      await this.runSources(runId);
      return (await this.runs.getById(runId)) ?? existing;
    } catch (err) {
      await this.runs.markTerminal(runId, {
        status: 'failed',
        errorMessage: sanitizeErrorMessage(err),
      });
      throw err;
    }
  }

  /** Fetches every source, merges them, and publishes the run, or marks it failed. */
  private async runSources(runId: string) {
    if (this.sources.length === 0) {
      await this.runs.markTerminal(runId, { status: 'failed', errorMessage: 'No plant sources' });
      return;
    }
    const { sourceRows, batches, companions, pests } = await this.fetchSources();
    const failed = sourceRows.filter((row) => row.status === 'failed');
    if (failed.length === sourceRows.length) {
      await this.runs.markTerminal(runId, {
        status: 'failed',
        errorMessage:
          failed
            .map((row) => row.errorMessage)
            .filter(Boolean)
            .join('. ') || 'All sources failed',
      });
      return;
    }

    const merge = mergeCatalogRecords(
      batches,
      this.sources.map((source) => source.id),
    );
    const { deprecateKeys, reactivated } = await this.statusChanges(merge.merged, sourceRows);
    countRecords(sourceRows, batches);

    const overall: Exclude<PipelineRunStatus, 'running'> =
      failed.length === 0 ? 'succeeded' : 'incomplete';
    const errorMessage =
      failed.length > 0
        ? failed.map((row) => `${row.sourceId}: ${row.errorMessage ?? 'failed'}`).join('. ')
        : null;

    const plants = merge.merged.map(toUpsert);
    const recordsRejected = merge.rejected + batches.reduce((n, b) => n + b.skipped, 0);
    const catalogHash = overall === 'succeeded' ? hashCatalog(plants, companions, pests) : null;
    // The catalog matches the last successful run and nothing needs
    // deprecating or reactivating: record the run, write no plants.
    const unchanged =
      catalogHash !== null &&
      deprecateKeys.length === 0 &&
      reactivated === 0 &&
      catalogHash === (await this.runs.latestPublishedHash());

    await this.runs.publish({
      runId,
      status: overall,
      errorMessage: unchanged
        ? [errorMessage, 'Catalog unchanged since the last run; nothing written']
            .filter(Boolean)
            .join('. ')
        : errorMessage,
      plants: unchanged ? [] : plants,
      deprecateKeys,
      companions: unchanged ? [] : companions,
      pests: unchanged ? [] : pests,
      plantsReactivated: reactivated,
      recordsRejected,
      sources: sourceRows,
      merges: unchanged
        ? []
        : merge.merged.map((plant) => ({
            varietyKey: plant.varietyKey,
            contributingSources: plant.contributingSources,
            fieldWinners: plant.fieldWinners,
          })),
      catalogHash,
    });
  }

  /** Every source's plants, pairs, and pests; a source that fails is recorded, not thrown. */
  private async fetchSources() {
    const sourceRows: PipelineRunSourceDto[] = [];
    const batches: SourceBatch[] = [];
    const companions: ProviderCompanion[] = [];
    const pests: ProviderPest[] = [];
    for (const provider of this.sources) {
      const sourceId = provider.id;
      try {
        const { plants, skipped } = await fetchAllFromProvider(provider);
        companions.push(...((await provider.companions?.()) ?? []));
        pests.push(...((await provider.pests?.()) ?? []));
        sourceRows.push({
          sourceId,
          status: 'succeeded',
          recordsAccepted: plants.length,
          recordsRejected: 0,
          errorMessage: null,
        });
        batches.push({ sourceId, plants, skipped });
      } catch (err) {
        sourceRows.push({
          sourceId,
          status: 'failed',
          recordsAccepted: 0,
          recordsRejected: 0,
          errorMessage: sanitizeErrorMessage(err),
        });
      }
    }
    return { sourceRows, batches, companions, pests };
  }

  /**
   * Plants to deprecate (gone from every source that confirmed it) and how
   * many deprecated plants come back. A plant the source still retires stays
   * deprecated: it is not reactivated.
   */
  private async statusChanges(merged: MergedPlant[], sourceRows: PipelineRunSourceDto[]) {
    const snapshots = await this.catalog.listSnapshots();
    const linksByPlant = new Map<string, string[]>();
    for (const link of await this.catalog.listSourceLinks()) {
      const ids = linksByPlant.get(link.plantId) ?? [];
      ids.push(link.sourceId);
      linksByPlant.set(link.plantId, ids);
    }
    const previous = snapshots.map((snap) => ({
      varietyKey: snap.varietyKey,
      sourceIds: linksByPlant.get(snap.id) ?? [],
      status: snap.status,
    }));
    const confirming = new Set(
      sourceRows
        .filter((row) => row.status === 'succeeded' && row.recordsAccepted > 0)
        .map((row) => row.sourceId),
    );
    const deprecateKeys = varietiesToDeprecate(
      previous,
      new Set(merged.map((plant) => plant.varietyKey)),
      confirming,
    );
    const offeredKeys = new Set(
      merged.filter((plant) => !plant.retirement).map((plant) => plant.varietyKey),
    );
    const reactivated = previous.filter(
      (plant) => plant.status === 'deprecated' && offeredKeys.has(plant.varietyKey),
    ).length;
    return { deprecateKeys, reactivated };
  }
}

/** One source's fetched plants, and how many unreadable records it left out. */
interface SourceBatch {
  sourceId: string;
  plants: ProviderPlant[];
  skipped: number;
}

/** Accepted and rejected counts on each succeeded source, now its records are read. */
function countRecords(sourceRows: PipelineRunSourceDto[], batches: SourceBatch[]) {
  for (const row of sourceRows) {
    const batch = batches.find((b) => b.sourceId === row.sourceId);
    if (row.status !== 'succeeded' || !batch) continue;
    const invalid = batch.plants.filter((p) => !p.commonName?.trim() || !p.species?.trim()).length;
    // Unreadable records the source left out count as rejected too.
    row.recordsRejected = invalid + batch.skipped;
    row.recordsAccepted = batch.plants.length - invalid;
  }
}

/**
 * A stable SHA-256 of what a run would publish, independent of source order:
 * plants, companion pairs, and pests: a release that changes only pairs or
 * pests is still a change. Each part joins the hash only when present, so a
 * catalog without it hashes as before.
 */
export function hashCatalog(
  plants: Array<{ varietyKey: string }>,
  companions: ProviderCompanion[] = [],
  pests: ProviderPest[] = [],
): string {
  const sorted = [...plants].sort((a, b) => a.varietyKey.localeCompare(b.varietyKey));
  const content =
    companions.length || pests.length
      ? { plants: sorted, companions, ...(pests.length ? { pests } : {}) }
      : sorted;
  return createHash('sha256').update(JSON.stringify(content)).digest('hex');
}

function toUpsert(plant: MergedPlant): PublishedPlant {
  return {
    varietyKey: plant.varietyKey,
    commonName: plant.commonName,
    species: plant.species,
    cultivar: plant.cultivar,
    plantType: plant.plantType,
    zoneMin: plant.zoneMin,
    zoneMax: plant.zoneMax,
    sunRequirements: plant.sunRequirements,
    waterNeeds: plant.waterNeeds,
    daysToMaturity: plant.daysToMaturity,
    spacingInches: plant.spacingInches,
    waterIntervalDays: plant.waterIntervalDays,
    fertilizeIntervalDays: plant.fertilizeIntervalDays,
    provider: plant.provider,
    providerExternalId: plant.providerExternalId,
    growingGuidance: plant.growingGuidance,
    rootstockSpacingInches: plant.rootstockSpacingInches,
    namedRootstocks: plant.namedRootstocks,
    rootstockCropCoefficients: plant.rootstockCropCoefficients,
    rootstockGrowth: plant.rootstockGrowth,
    sowingTemperature: plant.sowingTemperature,
    soilPh: plant.soilPh,
    seeding: plant.seeding,
    cropCoefficients: plant.cropCoefficients,
    family: plant.family,
    cropId: plant.cropId,
    frostTolerance: plant.frostTolerance,
    perennial: plant.perennial,
    retirement: plant.retirement,
    sourceLinks: plant.sourceLinks,
  };
}
