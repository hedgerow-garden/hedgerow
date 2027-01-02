import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiNoContentResponse, ApiOkResponse } from '@nestjs/swagger';
import type { AuthUser } from '@hedgerow/auth';
import { PestSightingRepository } from '@hedgerow/care-data';
import type { AppDatabase } from '@hedgerow/database';
import { GardenMembershipRepository } from '@hedgerow/gardens-data';
import { JOURNAL_ERRORS, JournalService } from '@hedgerow/journal';
import { JournalRepository } from '@hedgerow/journal-data';
import { BedRepository, PlantingRepository } from '@hedgerow/plantings-data';
import {
  JOURNAL_PHOTO_MAX_BYTES,
  journalEntryCreateSchema,
  journalEntryPatchSchema,
  journalEntrySchema,
  journalQuerySchema,
  journalSchema,
  type JournalEntryCreate,
  type JournalEntryPatch,
  type JournalQuery,
} from '@hedgerow/shared-types';
import { CurrentUser, SessionGuard } from '../auth/session.guard';
import { idOf } from '../common/ids';
import { Returns } from '../common/returns';
import { DATABASE } from '../database/database.tokens';
import { GardenMembershipGuard } from '../gardens/garden-membership.guard';
import { PHOTO_STORE, type RemovablePhotoStore } from './photo-store.provider';
import { PhotoSweeper } from './photo-sweeper';

/** Today on the server, as YYYY-MM-DD; the service allows a day ahead for time zones. */
const today = () => new Date().toISOString().slice(0, 10);

/** The part of an uploaded file the API reads; multer keeps it in memory. */
interface UploadedPhoto {
  buffer: Buffer;
}

/** A property's journal: dated notes with photos, and its pest sightings (ADR 0063). */
@Controller('gardens/:id/journal')
@UseGuards(SessionGuard, GardenMembershipGuard)
export class GardenJournalController {
  private readonly journal: JournalService;

  constructor(
    @Inject(DATABASE) bundle: { db: AppDatabase },
    @Inject(PHOTO_STORE) photos: RemovablePhotoStore,
    private readonly sweeper: PhotoSweeper,
  ) {
    const db = bundle.db;
    const beds = new BedRepository(db);
    const plantings = new PlantingRepository(db);
    const sightings = new PestSightingRepository(db);
    this.journal = new JournalService({
      memberships: new GardenMembershipRepository(db),
      store: new JournalRepository(db),
      places: {
        bedInGarden: async (gardenId, bedId) => (await beds.getInGarden(gardenId, bedId)) !== null,
        plantingBed: async (gardenId, plantingId) => {
          const planting = await plantings.getInGarden(gardenId, plantingId);
          return planting ? planting.bedId : undefined;
        },
      },
      sightings: { listSightings: (gardenId, bedId) => sightings.listSightings(gardenId, bedId) },
      photos,
    });
  }

  /** Newest first; `?bedId=` or `?plantingId=` narrows it to what is about that bed or planting. */
  @Get()
  @Returns(journalSchema)
  list(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query({ schema: journalQuerySchema }) query: JournalQuery,
  ) {
    return this.journal.list(id, user.id, query);
  }

  @Post()
  @Returns(journalEntrySchema, { status: 201 })
  write(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: journalEntryCreateSchema }) body: JournalEntryCreate,
  ) {
    return this.journal.write(id, user.id, body, today());
  }

  @Patch(':entryId')
  @Returns(journalEntrySchema)
  change(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('entryId', idOf('Journal entry')) entryId: string,
    @Body({ schema: journalEntryPatchSchema }) body: JournalEntryPatch,
  ) {
    return this.journal.change(id, user.id, { id: entryId, patch: body }, today());
  }

  @Delete(':entryId')
  @HttpCode(204)
  @ApiNoContentResponse()
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('entryId', idOf('Journal entry')) entryId: string,
  ) {
    await this.journal.remove(id, user.id, entryId);
    void this.sweeper.sweep();
  }

  /** One photo, as the form field `photo`: a JPEG, PNG, or WebP image of at most 5 MB. */
  @Post(':entryId/photos')
  @UseInterceptors(
    FileInterceptor('photo', {
      limits: { fileSize: JOURNAL_PHOTO_MAX_BYTES, files: 1, fields: 0 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['photo'],
      properties: { photo: { type: 'string', format: 'binary' } },
    },
  })
  @Returns(journalEntrySchema, { status: 201 })
  addPhoto(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('entryId', idOf('Journal entry')) entryId: string,
    @UploadedFile() file: UploadedPhoto | undefined,
  ) {
    if (!file) throw JOURNAL_ERRORS.notAPhoto();
    return this.journal.addPhoto(id, user.id, entryId, file.buffer);
  }

  /** A photo's bytes. Its id is new for every upload, so the browser may keep it. */
  @Get('photos/:photoId')
  @Header('Cache-Control', 'private, max-age=604800, immutable')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Security-Policy', "default-src 'none'; sandbox")
  @ApiOkResponse({
    description: 'The photo',
    content: {
      'image/jpeg': { schema: { type: 'string', format: 'binary' } },
      'image/png': { schema: { type: 'string', format: 'binary' } },
      'image/webp': { schema: { type: 'string', format: 'binary' } },
    },
  })
  async photo(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('photoId', idOf('Photo')) photoId: string,
  ) {
    const file = await this.journal.photo(id, user.id, photoId);
    return new StreamableFile(file.bytes, {
      type: file.contentType,
      length: file.bytes.byteLength,
      disposition: 'inline',
    });
  }

  @Delete('photos/:photoId')
  @HttpCode(204)
  @ApiNoContentResponse()
  async removePhoto(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('photoId', idOf('Photo')) photoId: string,
  ) {
    await this.journal.removePhoto(id, user.id, photoId);
    void this.sweeper.sweep();
  }
}
