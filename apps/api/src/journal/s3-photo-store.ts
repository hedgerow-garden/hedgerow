import {
  DeleteObjectsCommand,
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { PhotoStoreConfig } from './photo-config';

/** The most keys one DeleteObjects request takes. */
const DELETE_BATCH = 1000;

/**
 * Photos' bytes in an S3 bucket (ADR 0063): AWS, or a self-hosted
 * S3-compatible server such as SeaweedFS or Garage. Each photo is the object
 * `gardens/<property>/<photo>`.
 */
export class S3PhotoStore {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: Extract<PhotoStoreConfig, { kind: 's3' }>) {
    this.bucket = config.bucket;
    this.client = new S3Client({
      region: config.region,
      endpoint: config.endpoint,
      forcePathStyle: config.forcePathStyle,
      credentials: config.credentials,
    });
  }

  async put(gardenId: string, photoId: string, bytes: Uint8Array, contentType: string) {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key(gardenId, photoId),
        Body: bytes,
        ContentType: contentType,
      }),
    );
  }

  async get(gardenId: string, photoId: string): Promise<Uint8Array | null> {
    try {
      const object = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key(gardenId, photoId) }),
      );
      return object.Body ? await object.Body.transformToByteArray() : null;
    } catch (err) {
      if (err instanceof NoSuchKey) return null;
      throw err;
    }
  }

  /** Deletes photos' objects; one already gone counts as deleted. */
  async remove(photos: ReadonlyArray<{ gardenId: string; photoId: string }>): Promise<void> {
    for (let i = 0; i < photos.length; i += DELETE_BATCH) {
      const batch = photos.slice(i, i + DELETE_BATCH);
      const result = await this.client.send(
        new DeleteObjectsCommand({
          Bucket: this.bucket,
          Delete: { Objects: batch.map((p) => ({ Key: key(p.gardenId, p.photoId) })), Quiet: true },
        }),
      );
      const failed = result.Errors?.[0];
      if (failed) throw new Error(`photo store delete failed: ${failed.Code ?? 'unknown'}`);
    }
  }
}

function key(gardenId: string, photoId: string): string {
  return `gardens/${gardenId}/${photoId}`;
}
