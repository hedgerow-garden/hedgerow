import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NoticeService } from '@hedgerow/web-shared-ui';
import { GardensApiService } from '@hedgerow/web-gardens-data-access';
import { RestoreBackup } from './restore-backup';

function render(restore: (file: unknown) => Promise<unknown>) {
  const api = { restore: vi.fn(restore) };
  const router = { navigate: vi.fn(async () => true) };
  TestBed.configureTestingModule({
    providers: [
      { provide: GardensApiService, useValue: api },
      { provide: Router, useValue: router },
    ],
  });
  const fixture = TestBed.createComponent(RestoreBackup);
  fixture.detectChanges();
  const picker: HTMLInputElement = fixture.nativeElement.querySelector('input[type="file"]');
  const notices = TestBed.inject(NoticeService);
  /** Chooses a file in the picker, as a member would, and waits for the restore. */
  const choose = async (file: File) => {
    Object.defineProperty(picker, 'files', { value: [file], configurable: true });
    await fixture.componentInstance.restore(picker);
  };
  return { api, router, notices, choose, el: fixture.nativeElement as HTMLElement };
}

const json = (body: unknown, name = 'backup.json') =>
  new File([JSON.stringify(body)], name, { type: 'application/json' });

/** A file whose first block is a tar header, as a backup archive starts. */
function archive(): File {
  const header = new Uint8Array(512);
  header.set(new TextEncoder().encode('backup.json'), 0);
  header.set(new TextEncoder().encode('ustar'), 257);
  return new File([header], 'plot-backup-2026-12-31.tar');
}

describe('RestoreBackup (ADR 0056)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('restores the chosen file, names any plants left out, and opens the new property', async () => {
    const view = render(async () => ({
      gardenId: 'g9',
      name: 'Plot (restored)',
      leftOut: ['Okra', 'Yacon'],
    }));
    await view.choose(json({ format: 'hedgerow-property-backup' }));
    expect(view.api.restore).toHaveBeenCalledWith({ format: 'hedgerow-property-backup' });
    expect(view.notices.current()?.message).toBe(
      'Restored as Plot (restored). Left out, as this catalog lacks them: Okra, Yacon.',
    );
    expect(view.router.navigate).toHaveBeenCalledWith(['/gardens', 'g9', 'layout']);
  });

  it('sends a backup archive as it is, for the server to read as it arrives', async () => {
    const view = render(async () => ({ gardenId: 'g9', name: 'Plot', leftOut: [] }));
    const file = archive();
    await view.choose(file);
    expect(view.api.restore).toHaveBeenCalledWith(file);
    expect(view.notices.current()?.message).toBe('Restored as Plot.');
  });

  it('takes an archive past the size of an older backup file', async () => {
    const view = render(async () => ({ gardenId: 'g9', name: 'Plot', leftOut: [] }));
    const big = archive();
    Object.defineProperty(big, 'size', { value: 5_000_000_000 });
    await view.choose(big);
    expect(view.api.restore).toHaveBeenCalledWith(big);
  });

  it('says a file that is not JSON is not a backup, without sending it', async () => {
    const view = render(async () => ({}));
    await view.choose(new File(['not json'], 'notes.txt'));
    expect(view.api.restore).not.toHaveBeenCalled();
    expect(view.notices.current()).toMatchObject({
      kind: 'error',
      message: 'This file is not a Hedgerow backup',
    });
  });

  it('refuses a file larger than the server takes, without reading it', async () => {
    const view = render(async () => ({}));
    const big = json({});
    Object.defineProperty(big, 'size', { value: 210_000_000 });
    await view.choose(big);
    expect(view.api.restore).not.toHaveBeenCalled();
    expect(view.notices.current()?.message).toBe('This backup is larger than Hedgerow takes');
  });

  it("shows the server's reason a backup is damaged", async () => {
    const view = render(async () => {
      throw new HttpErrorResponse({
        status: 400,
        error: { error: { code: 'VALIDATION_ERROR', message: 'This backup is damaged: beds' } },
      });
    });
    await view.choose(json({ format: 'hedgerow-property-backup' }));
    expect(view.notices.current()?.message).toBe('This backup is damaged: beds');
    expect(view.router.navigate).not.toHaveBeenCalled();
  });

  it('does nothing when the picker is closed without a file', async () => {
    const view = render(async () => ({}));
    await view.choose(undefined as unknown as File);
    expect(view.api.restore).not.toHaveBeenCalled();
  });

  it('opens the file picker from its button', () => {
    const view = render(async () => ({}));
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    view.el.querySelector('button')!.click();
    expect(click).toHaveBeenCalled();
  });
});
