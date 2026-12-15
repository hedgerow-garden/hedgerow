import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Logger,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { AuthUser } from '@hedgerow/auth';
import { climateLookupFor } from '@hedgerow/garden-place';
import { domainError, type GardenService } from '@hedgerow/gardens';
import { type AppDatabase } from '@hedgerow/plant-catalog-data';
import { todayFor, type TodaySources } from '@hedgerow/reminder-delivery';
import type { TodayDto } from '@hedgerow/shared-types';
import {
  gardenCreateSchema,
  gardenListQuerySchema,
  gardenPatchSchema,
  isIsoDate,
} from '@hedgerow/shared-types';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { DATABASE } from '../database/database.tokens';
import { GardenMembershipGuard } from './garden-membership.guard';
import { openGardenService } from './garden-service.factory';
import { todaySources } from './today-sources';

@Controller('gardens')
@UseGuards(SessionGuard)
export class GardensController {
  private readonly logger = new Logger(GardensController.name);
  private readonly gardens: GardenService;
  private readonly todaySources: TodaySources;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    const climate = climateLookupFor();
    this.gardens = openGardenService(bundle.db, climate);
    this.todaySources = todaySources(bundle.db);
  }

  @Get()
  async list(
    @CurrentUser() user: AuthUser,
    @Query('page') pageRaw?: string,
    @Query('pageSize') pageSizeRaw?: string,
  ) {
    const parsed = gardenListQuerySchema.safeParse({ page: pageRaw, pageSize: pageSizeRaw });
    if (!parsed.success) {
      throw domainError('VALIDATION_ERROR', 'Invalid list query');
    }
    const started = Date.now();
    const result = await this.gardens.list(user.id, parsed.data.page, parsed.data.pageSize);
    this.logger.debug(`garden.list.assembly_ms=${Date.now() - started}`);
    return result;
  }

  @Get('today')
  async today(@CurrentUser() user: AuthUser, @Query('asOf') asOfRaw?: string): Promise<TodayDto> {
    const asOf = asOfRaw && isIsoDate(asOfRaw) ? asOfRaw : new Date().toISOString().slice(0, 10);
    return todayFor(this.todaySources, user.id, asOf);
  }

  @Post()
  @HttpCode(201)
  async create(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const parsed = gardenCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw domainError('VALIDATION_ERROR', gardenIssueMessage(body, parsed.error.issues[0]));
    }
    return this.gardens.create(user.id, parsed.data);
  }

  @Get(':id')
  @UseGuards(GardenMembershipGuard)
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.gardens.get(user.id, id);
  }

  @Patch(':id')
  @UseGuards(GardenMembershipGuard)
  patch(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const parsed = gardenPatchSchema.safeParse(body);
    if (!parsed.success) {
      throw domainError('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid garden');
    }
    return this.gardens.patch(user.id, id, parsed.data);
  }

  @Delete(':id')
  @HttpCode(204)
  @UseGuards(GardenMembershipGuard)
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.gardens.remove(user.id, id);
  }
}

function gardenIssueMessage(
  body: unknown,
  issue: { path: PropertyKey[]; message: string } | undefined,
): string {
  const place =
    body && typeof body === 'object' && 'place' in body
      ? (body as { place?: unknown }).place
      : undefined;
  if (issue?.path[0] === 'place' && place == null) return 'A garden address is required';
  return issue?.message ?? 'Invalid garden';
}
