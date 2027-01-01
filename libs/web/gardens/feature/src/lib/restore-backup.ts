import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { NoticeService } from '@hedgerow/web-shared-ui';
import { errorMessage, UserFacingError } from '@hedgerow/web-shared-data-access';
import { GardensApiService } from '@hedgerow/web-gardens-data-access';

/** The largest version 1 backup file (JSON) the server takes (apps/api main.ts). */
const MAX_JSON_BYTES = 200_000_000;
/** The largest backup archive the web image's nginx lets through (apps/web nginx.conf). */
const MAX_ARCHIVE_BYTES = 20 * 1024 ** 3;

/** Whether a file is a tar archive, by the `ustar` its first header holds. */
async function isArchive(file: File): Promise<boolean> {
  return (await file.slice(257, 262).text()) === 'ustar';
}

/**
 * Properties: restore a backup file as a new property of the member's own,
 * then open it. Nothing that exists is changed (ADR 0056).
 */
@Component({
  selector: 'og-restore-backup',
  standalone: true,
  template: `
    <input
      #picker
      type="file"
      accept=".tar,application/x-tar,.json,application/json"
      hidden
      (change)="restore(picker)"
    />
    <button
      type="button"
      class="btn btn-secondary"
      [attr.aria-busy]="notices.busyMap().has('restore-backup') || null"
      [disabled]="notices.busyMap().has('restore-backup')"
      (click)="picker.click()"
    >
      Restore a backup
    </button>
  `,
})
export class RestoreBackup {
  private readonly api = inject(GardensApiService);
  private readonly router = inject(Router);
  readonly notices = inject(NoticeService);

  async restore(picker: HTMLInputElement): Promise<void> {
    const file = picker.files?.[0];
    // The same file can be chosen again after a failure.
    picker.value = '';
    if (!file) return;
    await this.notices.run('restore-backup', async () => {
      try {
        const restored = await this.api.restore(await this.body(file));
        const leftOut = restored.leftOut.length
          ? ` Left out, as this catalog lacks them: ${restored.leftOut.join(', ')}.`
          : '';
        // After the move: leaving a page clears its notices.
        await this.router.navigate(['/gardens', restored.gardenId, 'layout']);
        this.notices.success(`Restored as ${restored.name}.${leftOut}`);
      } catch (err) {
        this.notices.error(errorMessage(err, 'Could not restore the backup'));
      }
    });
  }

  /**
   * What is sent: an archive as it is, for the server to read as a stream, or
   * an older backup file (JSON) parsed first.
   */
  private async body(file: File): Promise<unknown> {
    const archive = await isArchive(file);
    if (file.size > (archive ? MAX_ARCHIVE_BYTES : MAX_JSON_BYTES)) {
      throw new UserFacingError('This backup is larger than Hedgerow takes');
    }
    if (archive) return file;
    try {
      return JSON.parse(await file.text()) as unknown;
    } catch {
      throw new UserFacingError('This file is not a Hedgerow backup');
    }
  }
}
