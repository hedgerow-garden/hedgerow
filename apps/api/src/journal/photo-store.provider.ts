import type { Provider } from '@nestjs/common';
import type { AppDatabase } from '@hedgerow/database';
import type { PhotoStore } from '@hedgerow/journal';
import { PostgresPhotoStore } from '@hedgerow/journal-data';
import { DATABASE } from '../database/database.tokens';
import { photoStoreConfig } from './photo-config';
import { S3PhotoStore } from './s3-photo-store';

/** A photo store, and how the outbox sweeper deletes from it. */
export interface RemovablePhotoStore extends PhotoStore {
  remove(photos: ReadonlyArray<{ gardenId: string; photoId: string }>): Promise<void>;
}

/** The Nest token for the {@link RemovablePhotoStore} the settings choose. */
export const PHOTO_STORE = Symbol('PHOTO_STORE');

/** Postgres, or an S3 bucket when `PHOTO_STORE=s3` (ADR 0063). */
export const photoStoreProvider: Provider = {
  provide: PHOTO_STORE,
  inject: [DATABASE],
  useFactory: (bundle: { db: AppDatabase }): RemovablePhotoStore => {
    const config = photoStoreConfig();
    return config.kind === 's3' ? new S3PhotoStore(config) : new PostgresPhotoStore(bundle.db);
  },
};
