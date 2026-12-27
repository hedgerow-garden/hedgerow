import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { NoticeService } from '@hedgerow/web-shared-ui';
import { errorMessage, UserFacingError } from '@hedgerow/web-shared-data-access';
import { GardensApiService } from '@hedgerow/web-gardens-data-access';

/** The largest backup the server takes (apps/api main.ts). */
const MAX_BYTES = 200_000_000;

/**
 * Properties: restore a backup file as a new property of the member's own,
 * then open it. Nothing that exists is changed (ADR 0056).
 */
@Component({
  selector: 'og-restore-backup',
  standalone: true,
  template: `
    <input #picker type="file" accept="application/json,.json" hidden (change)="restore(picker)" />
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
        if (file.size > MAX_BYTES)
          throw new UserFacingError('This backup is larger than Hedgerow takes');
        let parsed: unknown;
        try {
          parsed = JSON.parse(await file.text());
        } catch {
          throw new UserFacingError('This file is not a Hedgerow backup');
        }
        const restored = await this.api.restore(parsed);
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
}
