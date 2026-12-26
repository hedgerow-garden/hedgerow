import {
  Controller,
  Get,
  HttpCode,
  Inject,
  Logger,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CatalogPipelineService, PIPELINE_ERRORS } from '@hedgerow/catalog-pipeline';
import { PipelineRunRepository } from '@hedgerow/plant-catalog-data';
import { type AppDatabase } from '@hedgerow/database';
import {
  pipelineRunDetailSchema,
  pipelineRunListQuerySchema,
  pipelineRunListSchema,
  pipelineRunStartedSchema,
  type PipelineRunListQueryParsed,
} from '@hedgerow/shared-types';
import type { AuthUser } from '@hedgerow/auth';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { securityEvent } from '../common/security-log';
import { DATABASE } from '../database/database.tokens';
import { AdminGuard } from './admin.guard';
import { openCatalogPipeline } from './catalog-pipeline.factory';
import { idOf } from '../common/ids';
import { Returns } from '../common/returns';

@Controller('admin/pipeline/runs')
@UseGuards(SessionGuard, AdminGuard)
export class PipelineRunsController {
  private readonly logger = new Logger(PipelineRunsController.name);
  private readonly pipeline: CatalogPipelineService;
  private readonly runs: PipelineRunRepository;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    ({ pipeline: this.pipeline, runs: this.runs } = openCatalogPipeline(bundle.db));
  }

  @Post()
  @HttpCode(202)
  @Returns(pipelineRunStartedSchema, { status: 202 })
  async start(@CurrentUser() user: AuthUser) {
    const run = await this.pipeline.start('operator');
    securityEvent('catalog_run_started', { user: user.id, run: run.id });
    void this.pipeline.executeRun(run.id).catch((err: unknown) => {
      this.logger.error(
        `catalog_run.failed run=${run.id} ${err instanceof Error ? err.message : String(err)}`,
        err instanceof Error ? err.stack : undefined,
      );
    });
    return { ...run, sources: [] };
  }

  @Get()
  @Returns(pipelineRunListSchema)
  list(@Query({ schema: pipelineRunListQuerySchema }) query: PipelineRunListQueryParsed) {
    return this.runs.list(query.page, query.pageSize);
  }

  @Get(':id')
  @Returns(pipelineRunDetailSchema)
  async detail(@Param('id', idOf('Pipeline run')) id: string) {
    const detail = await this.runs.getDetail(id);
    if (!detail) throw PIPELINE_ERRORS.runNotFound();
    return detail;
  }
}
