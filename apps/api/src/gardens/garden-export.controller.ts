import { Controller, Get, Inject, Param, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import type { AuthUser } from '@hedgerow/auth';
import {
  GardenMembershipRepository,
  GardenRepository,
  PlantingRepository,
  type AppDatabase,
} from '@hedgerow/plant-catalog-data';
import {
  PlantingExportService,
  domainError,
  type PlantingExportFile,
} from '@hedgerow/seasonal-plantings';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { DATABASE } from '../database/database.tokens';
import { GardenMembershipGuard } from './garden-membership.guard';

const FILES = new Map<string, PlantingExportFile>([
  ['plantings.csv', 'plantings'],
  ['harvests.csv', 'harvests'],
]);

/** A property's plantings and harvests as spreadsheet downloads (#301). */
@Controller('gardens/:id/export')
@UseGuards(SessionGuard, GardenMembershipGuard)
export class GardenExportController {
  private readonly exports: PlantingExportService;

  constructor(@Inject(DATABASE) bundle: { db: AppDatabase }) {
    this.exports = new PlantingExportService(
      new GardenMembershipRepository(bundle.db),
      new PlantingRepository(bundle.db),
      new GardenRepository(bundle.db),
    );
  }

  @Get(':file')
  async csv(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('file') name: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = FILES.get(name);
    if (!file) throw domainError('NOT_FOUND', 'No such export');
    const { filename, body } = await this.exports.csv(user.id, id, file, user.units);
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      // A household's records: no shared or browser cache keeps a copy.
      'Cache-Control': 'no-store',
    });
    return body;
  }
}
