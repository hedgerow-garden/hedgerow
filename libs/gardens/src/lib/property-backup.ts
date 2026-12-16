import type { MembershipReader } from '@hedgerow/auth';
import {
  domainError,
  exportFilename,
  propertyBackupSchema,
  type PropertyBackupDto,
  type RestoreResultDto,
} from '@hedgerow/shared-types';
import type { GardenStore, PropertyArchive } from './ports';

/**
 * A property as a backup file, for any member, and a backup restored as a new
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
   * @returns The file's name, from the property's name and the day, and its content.
   * @throws `NOT_FOUND` for a non-member.
   */
  async backup(
    userId: string,
    gardenId: string,
    now = new Date(),
  ): Promise<{ filename: string; body: PropertyBackupDto }> {
    const content = (await this.memberships.get(gardenId, userId))
      ? await this.archive.backupOf(gardenId)
      : null;
    if (!content) throw domainError('NOT_FOUND', 'Garden not found');
    return {
      filename: exportFilename(content.property.name, 'backup', now, 'json'),
      body: {
        format: 'hedgerow-property-backup',
        version: 1,
        exportedAt: now.toISOString(),
        ...content,
      },
    };
  }

  /**
   * Restore a backup as a new property. Its name gets " (restored)" when the
   * member already owns one by that name.
   *
   * @param file - The parsed JSON, not yet checked.
   * @throws `VALIDATION_ERROR` for a file that is not a backup or is damaged.
   */
  async restore(userId: string, file: unknown): Promise<RestoreResultDto> {
    const parsed = propertyBackupSchema.safeParse(file);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const notBackup =
        typeof file !== 'object' ||
        file === null ||
        (file as { format?: unknown }).format !== 'hedgerow-property-backup';
      throw domainError(
        'VALIDATION_ERROR',
        notBackup
          ? 'This file is not a Hedgerow backup'
          : `This backup is damaged: ${issue?.path.join('.') ?? ''} ${issue?.message ?? ''}`.trim(),
      );
    }
    const backup = parsed.data;
    const name = await this.freeName(userId, backup.property.name);
    const { gardenId, leftOut } = await this.archive.restore({ ownerId: userId, name, backup });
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
