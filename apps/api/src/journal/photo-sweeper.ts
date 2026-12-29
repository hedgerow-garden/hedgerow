import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import type { AppDatabase } from '@hedgerow/database';
import { JournalRepository } from '@hedgerow/journal-data';
import { DATABASE } from '../database/database.tokens';
import { PHOTO_STORE, type RemovablePhotoStore } from './photo-store.provider';

const SWEEP_EVERY_MS = 10 * 60 * 1000;
const BATCH = 200;

/**
 * Deletes from the photo store the bytes of photos deleted from the database,
 * whichever way they went: by a request, or by a cascade from their entry,
 * property, or owner's account. A trigger records each in an outbox; this
 * empties it at boot, every ten minutes, and after each delete request.
 *
 * @see ADR 0063
 */
@Injectable()
export class PhotoSweeper implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(PhotoSweeper.name);
  private readonly journal: JournalRepository;
  private timer: ReturnType<typeof setInterval> | null = null;
  private running: Promise<void> | null = null;

  constructor(
    @Inject(DATABASE) bundle: { db: AppDatabase },
    @Inject(PHOTO_STORE) private readonly store: RemovablePhotoStore,
  ) {
    this.journal = new JournalRepository(bundle.db);
  }

  onApplicationBootstrap() {
    void this.sweep();
    this.timer = setInterval(() => void this.sweep(), SWEEP_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Empties the outbox; a sweep already running is the one awaited. Never throws. */
  sweep(): Promise<void> {
    this.running ??= this.drain().finally(() => (this.running = null));
    return this.running;
  }

  private async drain() {
    try {
      for (;;) {
        const pending = await this.journal.pendingDeletions(BATCH);
        if (pending.length === 0) return;
        await this.store.remove(pending);
        await this.journal.clearDeletions(pending.map((p) => p.photoId));
        if (pending.length < BATCH) return;
      }
    } catch (err) {
      // The outbox keeps what is left; the next sweep tries again.
      this.logger.warn(`photos.sweep_failed ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
