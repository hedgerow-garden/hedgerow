import { describe, expect, it } from 'vitest';
import { assertBootEnv } from '../boot-env';
import { photoStoreConfig } from './photo-config';

const db = { DATABASE_URL: 'postgresql://x' };
const s3 = { PHOTO_STORE: 's3', PHOTO_S3_BUCKET: 'photos' };

describe('photo store settings (ADR 0063)', () => {
  it('keeps photos in Postgres unless PHOTO_STORE=s3', () => {
    expect(photoStoreConfig({})).toEqual({ kind: 'postgres' });
    expect(photoStoreConfig({ PHOTO_STORE: 'postgres' })).toEqual({ kind: 'postgres' });
  });

  it('reads an S3 bucket on AWS, with the SDK finding the credentials', () => {
    expect(photoStoreConfig(s3)).toEqual({
      kind: 's3',
      bucket: 'photos',
      endpoint: undefined,
      region: 'us-east-1',
      credentials: undefined,
      forcePathStyle: false,
    });
  });

  it('reads a self-hosted server, with the bucket in the path unless told otherwise', () => {
    const own = {
      ...s3,
      PHOTO_S3_ENDPOINT: 'http://photos-s3:8333',
      PHOTO_S3_REGION: 'garage',
      PHOTO_S3_ACCESS_KEY_ID: 'id',
      PHOTO_S3_SECRET_ACCESS_KEY: 'secret',
    };
    expect(photoStoreConfig(own)).toMatchObject({
      endpoint: 'http://photos-s3:8333',
      region: 'garage',
      credentials: { accessKeyId: 'id', secretAccessKey: 'secret' },
      forcePathStyle: true,
    });
    expect(photoStoreConfig({ ...own, PHOTO_S3_FORCE_PATH_STYLE: 'false' }).kind).toBe('s3');
    expect(photoStoreConfig({ ...own, PHOTO_S3_FORCE_PATH_STYLE: 'false' })).toMatchObject({
      forcePathStyle: false,
    });
  });

  it('stops the API on settings it cannot use', () => {
    expect(() => assertBootEnv({ ...db, ...s3 })).not.toThrow();
    expect(() => assertBootEnv({ ...db, PHOTO_STORE: 'disk' })).toThrow(/postgres or s3/);
    expect(() => assertBootEnv({ ...db, PHOTO_STORE: 's3' })).toThrow(/PHOTO_S3_BUCKET/);
    expect(() => assertBootEnv({ ...db, ...s3, PHOTO_S3_ACCESS_KEY_ID: 'id' })).toThrow(
      /set together/,
    );
    expect(() => assertBootEnv({ ...db, ...s3, PHOTO_S3_ENDPOINT: 'photos-s3:8333' })).toThrow(
      /http or https URL/,
    );
    expect(() => assertBootEnv({ ...db, ...s3, PHOTO_S3_FORCE_PATH_STYLE: 'yes' })).toThrow(
      /true or false/,
    );
  });
});
