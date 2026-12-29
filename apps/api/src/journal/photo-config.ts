/** Where journal photos' bytes are kept, from the environment (ADR 0063). */
export type PhotoStoreConfig =
  | { kind: 'postgres' }
  | {
      kind: 's3';
      bucket: string;
      /** An S3-compatible server's URL; unset for AWS itself. */
      endpoint: string | undefined;
      region: string;
      /** Unset for the SDK's own lookup (environment, profile, instance role). */
      credentials: { accessKeyId: string; secretAccessKey: string } | undefined;
      /** Bucket in the path, not the host name; most self-hosted servers need it. */
      forcePathStyle: boolean;
    };

/** The photo store settings; Postgres unless `PHOTO_STORE=s3`. Checked at boot by `assertBootEnv`. */
export function photoStoreConfig(env: NodeJS.ProcessEnv = process.env): PhotoStoreConfig {
  if (env['PHOTO_STORE']?.trim() !== 's3') return { kind: 'postgres' };
  const endpoint = env['PHOTO_S3_ENDPOINT']?.trim() || undefined;
  const accessKeyId = env['PHOTO_S3_ACCESS_KEY_ID']?.trim();
  const secretAccessKey = env['PHOTO_S3_SECRET_ACCESS_KEY'];
  const pathStyle = env['PHOTO_S3_FORCE_PATH_STYLE']?.trim();
  return {
    kind: 's3',
    bucket: env['PHOTO_S3_BUCKET']?.trim() ?? '',
    endpoint,
    region: env['PHOTO_S3_REGION']?.trim() || 'us-east-1',
    credentials: accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey } : undefined,
    forcePathStyle: pathStyle ? pathStyle === 'true' : Boolean(endpoint),
  };
}

/**
 * What is wrong with the photo store settings, for the API to stop on.
 *
 * @returns `null` when they are usable.
 */
export function photoStoreProblem(env: NodeJS.ProcessEnv): string | null {
  const kind = env['PHOTO_STORE']?.trim();
  if (kind && kind !== 'postgres' && kind !== 's3') {
    return `PHOTO_STORE must be postgres or s3: ${kind}`;
  }
  if (kind !== 's3') return null;
  if (!env['PHOTO_S3_BUCKET']?.trim()) return 'PHOTO_S3_BUCKET is required when PHOTO_STORE=s3';
  const id = Boolean(env['PHOTO_S3_ACCESS_KEY_ID']?.trim());
  const secret = Boolean(env['PHOTO_S3_SECRET_ACCESS_KEY']?.trim());
  if (id !== secret) {
    return 'PHOTO_S3_ACCESS_KEY_ID and PHOTO_S3_SECRET_ACCESS_KEY must be set together';
  }
  const endpoint = env['PHOTO_S3_ENDPOINT']?.trim();
  if (endpoint && !/^https?:\/\/[^\s/]+/.test(endpoint)) {
    return `PHOTO_S3_ENDPOINT must be an http or https URL: ${endpoint}`;
  }
  const pathStyle = env['PHOTO_S3_FORCE_PATH_STYLE']?.trim();
  if (pathStyle && pathStyle !== 'true' && pathStyle !== 'false') {
    return `PHOTO_S3_FORCE_PATH_STYLE must be true or false: ${pathStyle}`;
  }
  return null;
}
