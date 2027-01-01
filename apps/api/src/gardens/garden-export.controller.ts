import { Readable } from 'node:stream';
import {
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ApiBody, ApiConsumes, ApiOkResponse, ApiProduces } from '@nestjs/swagger';
import type { AuthUser } from '@hedgerow/auth';
import { PropertyBackupService } from '@hedgerow/gardens';
import {
  GardenMembershipRepository,
  GardenRepository,
  PropertyBackupRepository,
  openBackupArchive,
  writeBackupArchive,
  type BackupPhotos,
} from '@hedgerow/gardens-data';
import { PlantingRepository } from '@hedgerow/plantings-data';
import { type AppDatabase } from '@hedgerow/database';
import {
  PlantingExportService,
  domainError,
  type PlantingExportFile,
} from '@hedgerow/seasonal-plantings';
import { restoreResultSchema } from '@hedgerow/shared-types';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { DATABASE } from '../database/database.tokens';
import { GardenMembershipGuard } from './garden-membership.guard';
import { Returns } from '../common/returns';
import { PHOTO_STORE } from '../journal/photo-store.provider';

const FILES = new Map<string, PlantingExportFile>([
  ['plantings.csv', 'plantings'],
  ['harvests.csv', 'harvests'],
]);

/** Headers for a download of a household's records. */
function download(res: Response, type: string, filename: string): void {
  res.set({
    'Content-Type': type,
    'Content-Disposition': `attachment; filename="${filename}"`,
    // A household's records: no shared or browser cache keeps a copy.
    'Cache-Control': 'no-store',
  });
}

function backupService(db: AppDatabase, photos: BackupPhotos): PropertyBackupService {
  return new PropertyBackupService(
    new GardenMembershipRepository(db),
    new GardenRepository(db),
    new PropertyBackupRepository(db, photos),
  );
}

/** A property's plantings and harvests as spreadsheets, and the whole property as a backup (#301). */
@Controller('gardens/:id/export')
@UseGuards(SessionGuard, GardenMembershipGuard)
export class GardenExportController {
  private readonly exports: PlantingExportService;
  private readonly backups: PropertyBackupService;

  constructor(
    @Inject(DATABASE) bundle: { db: AppDatabase },
    @Inject(PHOTO_STORE) photos: BackupPhotos,
  ) {
    this.exports = new PlantingExportService(
      new GardenMembershipRepository(bundle.db),
      new PlantingRepository(bundle.db),
      new GardenRepository(bundle.db),
    );
    this.backups = backupService(bundle.db, photos);
  }

  // Declared before `:file`, which would otherwise take this name.
  @Get('backup.tar')
  @ApiProduces('application/x-tar')
  @ApiOkResponse({
    description:
      'The backup archive (tar): `backup.json`, a `PropertyBackup`, then each photo it names.',
    content: { 'application/x-tar': { schema: { type: 'string', format: 'binary' } } },
  })
  async backup(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { filename, body, photos } = await this.backups.backup(user.id, id);
    download(res, 'application/x-tar', filename);
    // Streamed a photo at a time: a property with years of photos is never
    // held in memory. A failure partway cuts the download short, and a
    // restore refuses a cut-off archive.
    return new StreamableFile(Readable.from(writeBackupArchive(JSON.stringify(body), photos)));
  }

  @Get(':file')
  @ApiProduces('text/csv')
  @ApiOkResponse({
    description: '`plantings.csv` or `harvests.csv`.',
    content: { 'text/csv': { schema: { type: 'string' } } },
  })
  async csv(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('file') name: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = FILES.get(name);
    if (!file) throw domainError('NOT_FOUND', 'No such export');
    const { filename, body } = await this.exports.csv(user.id, id, file, user.units);
    download(res, 'text/csv; charset=utf-8', filename);
    return body;
  }
}

/** A backup restored as a new property owned by whoever restores it (ADR 0056). */
@Controller('gardens/restore')
@UseGuards(SessionGuard)
export class GardenRestoreController {
  private readonly backups: PropertyBackupService;

  constructor(
    @Inject(DATABASE) bundle: { db: AppDatabase },
    @Inject(PHOTO_STORE) photos: BackupPhotos,
  ) {
    this.backups = backupService(bundle.db, photos);
  }

  @Post()
  @HttpCode(201)
  @Returns(restoreResultSchema, { status: 201 })
  // The service parses the file itself, so a damaged one is answered with
  // where it is damaged, which the validation pipe's message cannot say.
  @ApiConsumes('application/x-tar', 'application/json')
  @ApiBody({
    description:
      'A backup archive (tar) as `GET …/export/backup.tar` makes it, read as a stream; ' +
      'or a version 1 backup file (JSON, up to 200 MB), which Hedgerow made before.',
    schema: { type: 'string', format: 'binary' },
  })
  async restore(@CurrentUser() user: AuthUser, @Req() req: Request) {
    if (!req.is('application/x-tar')) return this.backups.restore(user.id, req.body as unknown);
    const { property, photos } = await openBackupArchive(req as AsyncIterable<Uint8Array>);
    return this.backups.restore(user.id, property, photos);
  }
}
