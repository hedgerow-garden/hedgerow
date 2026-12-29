import { Module } from '@nestjs/common';
import { GardenMembershipGuard } from '../gardens/garden-membership.guard';
import { GardenJournalController } from './garden-journal.controller';
import { PHOTO_STORE, photoStoreProvider } from './photo-store.provider';
import { PhotoSweeper } from './photo-sweeper';

/** The journal, and the photo store its photos live in, which backups use too (ADR 0063). */
@Module({
  controllers: [GardenJournalController],
  providers: [GardenMembershipGuard, photoStoreProvider, PhotoSweeper],
  exports: [PHOTO_STORE],
})
export class JournalModule {}
