import type { MembershipReader } from '@hedgerow/auth';
import {
  backupPhotoFile,
  dataUrlImage,
  domainError,
  exportFilename,
  photoType,
  propertyBackupSchema,
  propertyBackupV1Schema,
  type PropertyBackupDto,
  type PropertyBackupV1Dto,
  type RestoreResultDto,
} from '@hedgerow/shared-types';
import type { BackupPhoto, GardenStore, PropertyArchive } from './ports';

/**
 * A property as a backup, for any member, and a backup restored as a new
 * property owned by whoever restores it. Restoring never changes a property
 * that exists.
 *
 * @see ADR 0056
 */
export class PropertyBackupService {
  constructor(
    private readonly memberships: MembershipReader,
    private readonly gardens: Pick<GardenStore, 'findOwnedByNormalizedName'>,
    private readonly archive: PropertyArchive,
  ) {}

  /**
   * @returns The archive's name, from the property's name and the day, its
   *   `backup.json`, and its photos, read as they are asked for.
   * @throws `NOT_FOUND` for a non-member.
   */
  async backup(
    userId: string,
    gardenId: string,
    now = new Date(),
  ): Promise<{ filename: string; body: PropertyBackupDto; photos: AsyncIterable<BackupPhoto> }> {
    const found = (await this.memberships.get(gardenId, userId))
      ? await this.archive.backupOf(gardenId)
      : null;
    if (!found) throw domainError('NOT_FOUND', 'Garden not found');
    return {
      filename: exportFilename(found.content.property.name, 'backup', now, 'tar'),
      body: {
        format: 'hedgerow-property-backup',
        version: 2,
        exportedAt: now.toISOString(),
        ...found.content,
      },
      photos: found.photos,
    };
  }

  /**
   * Restore a backup as a new property. Its name gets " (restored)" when the
   * member already owns one by that name.
   *
   * @param file - The parsed `backup.json` of an archive, or a whole version 1
   *   file; not yet checked.
   * @param photos - The archive's photos, after its `backup.json`; none for a
   *   version 1 file, which holds its own.
   * @throws `VALIDATION_ERROR` for a file that is not a backup or is damaged.
   */
  async restore(
    userId: string,
    file: unknown,
    photos: AsyncIterable<BackupPhoto> = noPhotos(),
  ): Promise<RestoreResultDto> {
    const parsed =
      (file as { version?: unknown } | null)?.version === 1
        ? propertyBackupV1Schema.safeParse(file)
        : propertyBackupSchema.safeParse(file);
    if (!parsed.success) throw unreadable(file, parsed.error.issues[0]);
    const restoring =
      parsed.data.version === 1 ? fromVersion1(parsed.data) : { backup: parsed.data, photos };
    const name = await this.freeName(userId, restoring.backup.property.name);
    const { gardenId, leftOut } = await this.archive.restore({
      ownerId: userId,
      name,
      ...restoring,
    });
    return { gardenId, name, leftOut };
  }

  /** The backup's name, or the first "(restored)", "(restored 2)", … the member does not own. */
  private async freeName(userId: string, name: string): Promise<string> {
    for (let n = 1; ; n++) {
      const suffix = n === 1 ? '' : n === 2 ? ' (restored)' : ` (restored ${n - 1})`;
      const candidate = `${name.slice(0, 120 - suffix.length)}${suffix}`;
      const taken = await this.gardens.findOwnedByNormalizedName(userId, candidate.toLowerCase());
      if (!taken) return candidate;
    }
  }
}

async function* noPhotos(): AsyncGenerator<BackupPhoto> {}

/** The error a household is shown for a file no schema reads. */
function unreadable(
  file: unknown,
  issue: { path: PropertyKey[]; message: string } | undefined,
): Error {
  const notBackup =
    typeof file !== 'object' ||
    file === null ||
    (file as { format?: unknown }).format !== 'hedgerow-property-backup';
  return domainError(
    'VALIDATION_ERROR',
    notBackup
      ? 'This file is not a Hedgerow backup'
      : `This backup is damaged: ${issue?.path.join('.') ?? ''} ${issue?.message ?? ''}`.trim(),
  );
}

/** A base64 string's bytes; none when it does not decode, which a restore refuses as no image. */
function fromBase64(data: string): Uint8Array {
  try {
    return Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  } catch {
    return new Uint8Array(0);
  }
}

/**
 * A version 1 file as a version 2 backup and its photos, so both restore one
 * way. A planting photo that is not an image is left out, as before.
 */
function fromVersion1(v1: PropertyBackupV1Dto): {
  backup: PropertyBackupDto;
  photos: AsyncIterable<BackupPhoto>;
} {
  const files: BackupPhoto[] = [];
  const plantings = v1.plantings.map((planting) => {
    const photo = planting.photo === null ? null : dataUrlImage(planting.photo);
    if (!photo) return { ...planting, photo: null };
    const name = backupPhotoFile('plantings', files.length, photo.type);
    files.push({ name, bytes: photo.bytes });
    return { ...planting, photo: name };
  });
  let journalPhotos = 0;
  const journal = v1.journal?.map((entry) => ({
    ...entry,
    photos: entry.photos.map((data) => {
      const bytes = fromBase64(data);
      // A photo that is no image keeps a name the restore refuses, as before.
      const name = backupPhotoFile('journal', journalPhotos++, photoType(bytes) ?? 'image/jpeg');
      files.push({ name, bytes });
      return name;
    }),
  }));
  return {
    backup: { ...v1, version: 2, plantings, ...(journal ? { journal } : {}) },
    photos: (async function* () {
      yield* files;
    })(),
  };
}
