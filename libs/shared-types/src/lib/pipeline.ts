import { z } from 'zod';

export const pipelineRunStatusSchema = z
  .enum(['running', 'succeeded', 'failed', 'incomplete'])
  .meta({ id: 'PipelineRunStatus' });
export type PipelineRunStatus = z.infer<typeof pipelineRunStatusSchema>;

/**
 * `schedule`: runs from the daily scheduler, since removed; kept for their history.
 *
 * @see ADR 0020
 */
export const pipelineTriggeredBySchema = z
  .enum(['operator', 'schedule'])
  .meta({ id: 'PipelineTriggeredBy' });
/** Who started a run; see {@link pipelineTriggeredBySchema}. */
export type PipelineTriggeredBy = z.infer<typeof pipelineTriggeredBySchema>;

export const pipelineSourceStatusSchema = z
  .enum(['succeeded', 'failed'])
  .meta({ id: 'PipelineSourceStatus' });
export type PipelineSourceStatus = z.infer<typeof pipelineSourceStatusSchema>;

export const pipelineRunSourceSchema = z
  .object({
    sourceId: z.string(),
    status: pipelineSourceStatusSchema,
    recordsAccepted: z.number(),
    recordsRejected: z.number(),
    errorMessage: z.string().nullable(),
  })
  .meta({ id: 'PipelineRunSource', description: 'What one source gave a catalog run.' });
export interface PipelineRunSourceDto extends z.infer<typeof pipelineRunSourceSchema> {}

export const pipelineRunSummarySchema = z
  .object({
    id: z.guid(),
    status: pipelineRunStatusSchema,
    triggeredBy: pipelineTriggeredBySchema,
    startedAt: z.string(),
    finishedAt: z.string().nullable(),
    plantsUpserted: z.number(),
    plantsDeprecated: z.number(),
    plantsReactivated: z.number(),
    recordsRejected: z.number(),
    errorMessage: z.string().nullable(),
  })
  .meta({ id: 'PipelineRunSummary', description: 'A catalog run and its totals.' });
export interface PipelineRunSummaryDto extends z.infer<typeof pipelineRunSummarySchema> {}

/** A run just started: no source has reported yet. */
export const pipelineRunStartedSchema = pipelineRunSummarySchema
  .extend({ sources: z.array(pipelineRunSourceSchema) })
  .meta({ id: 'PipelineRunStarted', description: 'A catalog run just started.' });

export const pipelineMergeDecisionSchema = z
  .object({
    varietyKey: z.string(),
    contributingSources: z.array(z.string()),
    /** Each field, and the source whose value won it. */
    fieldWinners: z.record(z.string(), z.string()),
  })
  .meta({ id: 'PipelineMergeDecision', description: 'Which source gave each field of a plant.' });
export interface PipelineMergeDecisionDto extends z.infer<typeof pipelineMergeDecisionSchema> {}

export const pipelineRunDetailSchema = pipelineRunSummarySchema
  .extend({
    sources: z.array(pipelineRunSourceSchema),
    merges: z.array(pipelineMergeDecisionSchema),
  })
  .meta({ id: 'PipelineRunDetail', description: 'A catalog run, by source and merge.' });
export interface PipelineRunDetailDto extends z.infer<typeof pipelineRunDetailSchema> {}

export const pipelineRunListSchema = z
  .object({
    items: z.array(pipelineRunSummarySchema),
    page: z.number(),
    pageSize: z.number(),
    totalCount: z.number(),
  })
  .meta({ id: 'PipelineRunList', description: 'A page of catalog runs, newest first.' });
export interface PipelineRunListDto extends z.infer<typeof pipelineRunListSchema> {}
