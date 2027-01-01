import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { JournalDto, JournalEntryDto, PestSightingDto } from '@hedgerow/shared-types';
import { JournalApiService, type QueuedNote } from '@hedgerow/web-journal-data-access';
import { PlantingsApiService } from '@hedgerow/web-plantings-data-access';
import { settled } from '@hedgerow/web-shared-ui/testing';
import { GardenJournalPage } from './garden-journal.page';

const entry = (over: Partial<JournalEntryDto> = {}): JournalEntryDto => ({
  id: 'e1',
  writtenOn: '2026-06-03',
  note: 'Earthed up the potatoes.',
  bedId: 'b1',
  bedName: 'North',
  plantingId: 'p1',
  plantingName: 'Potato',
  author: 'Ann',
  photos: [],
  ...over,
});
const sighting = {
  id: 's1',
  bedId: 'b1',
  bedName: 'North',
  plantingId: null,
  pest: { source: 'catalog', id: 'aphids', name: 'Aphids' },
  seenOn: '2026-06-03',
  severity: 'spreading',
  note: 'Under the leaves',
  recordedBy: 'Olive',
} as unknown as PestSightingDto;
const journal = (over: Partial<JournalDto> = {}): JournalDto => ({
  myRole: 'owner',
  entries: [entry()],
  sightings: [],
  olderBefore: null,
  ...over,
});

const waiting = (over: Partial<QueuedNote> = {}): QueuedNote => ({
  gardenId: 'g1',
  body: { id: 'n1', writtenOn: '2026-06-03', note: 'First frost on the squash.' },
  bedName: 'North',
  plantingName: null,
  queuedAt: 1,
  ...over,
});

function render(list: () => Promise<JournalDto>, queued: QueuedNote[] = []) {
  const api = {
    list: vi.fn(list),
    write: vi.fn(async (): Promise<JournalEntryDto | null> => entry({ id: 'e2' })),
    send: vi.fn(async () => 0),
    pending: vi.fn(async () => queued),
    discard: vi.fn(async () => undefined),
    change: vi.fn(async () => entry()),
    remove: vi.fn(async () => undefined),
    addPhoto: vi.fn(async (_gardenId: string, _entryId: string, _photo: Blob) => entry()),
    removePhoto: vi.fn(async () => undefined),
    photoUrl: (gardenId: string, photoId: string) =>
      `/api/gardens/${gardenId}/journal/photos/${photoId}`,
  };
  const plantings = {
    list: vi.fn(async () => ({
      myRole: 'collaborator',
      beds: [
        { id: 'b1', name: 'North' },
        { id: 'b2', name: 'South' },
      ],
      plantings: [
        { id: 'p1', commonName: 'Potato', cultivar: null, bedId: 'b1' },
        { id: 'p2', commonName: 'Kale', cultivar: null, bedId: 'b2' },
      ],
    })),
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      {
        provide: ActivatedRoute,
        useValue: {
          snapshot: {
            paramMap: convertToParamMap({ id: 'g1' }),
            queryParamMap: convertToParamMap({}),
          },
        },
      },
      { provide: JournalApiService, useValue: api },
      { provide: PlantingsApiService, useValue: plantings },
    ],
  });
  const fixture = TestBed.createComponent(GardenJournalPage);
  fixture.autoDetectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, el, api, plantings, page: fixture.componentInstance };
}

const text = (el: Element) => el.textContent?.replace(/\s+/g, ' ') ?? '';
const button = (el: HTMLElement, name: string) =>
  [...el.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name,
  )!;

/** A photo file the page's shrinking can read, with the browser's image calls stubbed. */
function stubPhotoShrinking() {
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => ({ width: 3200, height: 1600, close: vi.fn() })),
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) =>
    done(new Blob(['jpeg'], { type: 'image/jpeg' })),
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('GardenJournalPage (#305)', () => {
  it('lists notes and sightings by day, with what each is about and who wrote it', async () => {
    const { fixture, el } = render(async () =>
      journal({
        entries: [entry(), entry({ id: 'e0', writtenOn: '2026-05-01', note: 'Ordered seed.' })],
        sightings: [sighting],
      }),
    );
    await settled(fixture);
    const lines = [...el.querySelectorAll('.journal-line')].map(text);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain('North · Potato · Ann');
    expect(lines[0]).toContain('Earthed up the potatoes.');
    expect(lines[1]).toContain('Pest seen: Aphids, spreading');
    expect(lines[1]).toContain('Under the leaves');
    expect(lines[2]).toContain('Ordered seed.');
  });

  it('shows older entries below on asking, and offers no more once it reaches the first', async () => {
    const pages: Record<string, JournalDto> = {
      first: journal({ olderBefore: '2026-06-01' }),
      older: journal({
        entries: [entry({ id: 'e0', writtenOn: '2026-05-01', note: 'Ordered seed.' })],
      }),
    };
    const { fixture, el, api } = render(async () => pages['first']!);
    api.list.mockImplementation(async (...args: unknown[]) =>
      (args[1] as { before?: string } | undefined)?.before ? pages['older']! : pages['first']!,
    );
    await settled(fixture);
    button(el, 'Show older entries').click();
    await settled(fixture);
    expect(api.list).toHaveBeenLastCalledWith('g1', { before: '2026-06-01' });
    const lines = [...el.querySelectorAll('.journal-line')].map(text);
    expect(lines.at(-1)).toContain('Ordered seed.');
    expect(lines).toHaveLength(2);
    expect(button(el, 'Show older entries')).toBeUndefined();
  });

  it('says so when older entries cannot be loaded, and keeps the ones shown', async () => {
    const { fixture, el, api } = render(async () => journal({ olderBefore: '2026-06-01' }));
    await settled(fixture);
    api.list.mockRejectedValueOnce(new HttpErrorResponse({ status: 500 }));
    button(el, 'Show older entries').click();
    await settled(fixture);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Could not load older entries',
    );
    expect(el.querySelectorAll('.journal-line')).toHaveLength(1);
    expect(button(el, 'Show older entries').disabled).toBe(false);
  });

  it('shows photos with their day in the text alternative', async () => {
    const { fixture, el } = render(async () =>
      journal({ entries: [entry({ photos: [{ id: 'ph1', contentType: 'image/jpeg' }] })] }),
    );
    await settled(fixture);
    const img = el.querySelector<HTMLImageElement>('.journal-photos img')!;
    expect(img.getAttribute('src')).toBe('/api/gardens/g1/journal/photos/ph1');
    expect(img.alt).toMatch(/^Photo 1 from /);
    expect(img.getAttribute('loading')).toBe('lazy');
  });

  it('offers a viewer no form and no buttons', async () => {
    const { fixture, el } = render(async () =>
      journal({
        myRole: 'viewer',
        entries: [entry({ photos: [{ id: 'ph1', contentType: 'image/jpeg' }] })],
      }),
    );
    await settled(fixture);
    expect(el.querySelector('form')).toBeNull();
    expect(el.querySelectorAll('.journal-line button')).toHaveLength(0);
  });

  it('says nothing is written yet', async () => {
    const { fixture, el } = render(async () => journal({ entries: [] }));
    await settled(fixture);
    expect(text(el)).toContain('Nothing written yet.');
  });

  it('offers the form offline from the plantings kept on the device, without photos (#542)', async () => {
    const { fixture, el } = render(async () => {
      throw new HttpErrorResponse({ status: 0 });
    });
    await settled(fixture);
    expect(text(el)).toContain(
      'Connect to read the journal. A note you write now waits on this device.',
    );
    expect(el.querySelector('form[aria-label="Write in the journal"]')).not.toBeNull();
    expect(el.querySelector<HTMLInputElement>('input[type="file"]')?.disabled).toBe(true);
    expect(text(el)).toContain('Photos need a connection.');
  });

  it('keeps a note written offline on the device and says so (#542)', async () => {
    const { fixture, el, api, page } = render(async () => journal());
    await settled(fixture);
    api.write.mockResolvedValueOnce(null);
    api.pending.mockResolvedValue([waiting()]);
    page.bedId = 'b1';
    page.note = 'First frost on the squash.';
    page.photos = [new File(['a'], 'a.jpg')];
    await page.save();
    await settled(fixture);
    expect(api.write).toHaveBeenCalledWith(
      'g1',
      expect.objectContaining({ note: 'First frost on the squash.' }),
      { bedName: 'North', plantingName: null },
    );
    expect(api.addPhoto).not.toHaveBeenCalled();
    expect(el.querySelector('[role="status"]')?.textContent).toContain(
      'the note waits on this device, without its photos',
    );
    const list = el.querySelector('[aria-label="Notes waiting to send"]');
    expect(text(list!)).toContain('North');
    expect(text(list!)).toContain('Sent when you are online.');
    expect(page.note).toBe('');
  });

  it('sends waiting notes before reading the journal, and discards one (#542)', async () => {
    const { fixture, el, api } = render(
      async () => journal(),
      [waiting({ failedMessage: 'Planting not found' })],
    );
    await settled(fixture);
    expect(api.send).toHaveBeenCalledWith('g1');
    expect(api.send.mock.invocationCallOrder[0]).toBeLessThan(
      api.list.mock.invocationCallOrder[0]!,
    );
    expect(text(el)).toContain('Not sent: Planting not found');
    button(el, 'Discard the note from Jun 3, 2026').click();
    await settled(fixture);
    expect(api.discard).toHaveBeenCalledWith('n1');
  });

  it('loads again when the connection returns', async () => {
    const { fixture, api } = render(async () => journal());
    await settled(fixture);
    window.dispatchEvent(new Event('online'));
    await settled(fixture);
    expect(api.send).toHaveBeenCalledTimes(2);
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it('says when the journal cannot be read', async () => {
    const { fixture, el } = render(async () => {
      throw new HttpErrorResponse({ status: 500 });
    });
    await settled(fixture);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Could not load the journal');
  });

  it('offers the chosen bed’s plantings, and writes a note with its photos, shrunk', async () => {
    stubPhotoShrinking();
    const { fixture, el, api, page } = render(async () => journal());
    await settled(fixture);
    expect(page.plantingsIn('b2')).toEqual([{ id: 'p2', name: 'Kale', bedId: 'b2' }]);
    expect(page.plantingsIn('')).toHaveLength(2);
    page.bedId = 'b1';
    page.plantingId = 'p1';
    page.note = 'Lifted the first potatoes.';
    page.photos = [new File(['a'], 'a.jpg'), new File(['b'], 'b.jpg')];
    await page.save();
    await settled(fixture);
    expect(api.write).toHaveBeenCalledWith(
      'g1',
      {
        writtenOn: page.writtenOn,
        note: 'Lifted the first potatoes.',
        bedId: 'b1',
        plantingId: 'p1',
      },
      { bedName: 'North', plantingName: 'Potato' },
    );
    expect(api.addPhoto).toHaveBeenCalledTimes(2);
    expect(api.addPhoto.mock.calls[0]![1]).toBe('e2');
    expect(page.note).toBe('');
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it('keeps the note when a photo cannot be added, and says how many were not', async () => {
    // No stubs: this browser cannot read the files as images.
    const { fixture, el, api, page } = render(async () => journal());
    await settled(fixture);
    page.note = 'Mulched.';
    page.photos = [new File(['a'], 'a.jpg'), new File(['b'], 'b.jpg')];
    await page.save();
    await settled(fixture);
    expect(api.write).toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'The entry is saved, but 2 photos could not be added.',
    );
  });

  it('says when the entry itself cannot be saved', async () => {
    const { fixture, el, api, page } = render(async () => journal());
    await settled(fixture);
    api.write.mockRejectedValueOnce(
      new HttpErrorResponse({
        status: 404,
        error: { error: { code: 'NOT_FOUND', message: 'Planting not found' } },
      }),
    );
    page.note = 'Mulched.';
    await page.save();
    await settled(fixture);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Planting not found');
    expect(page.note).toBe('Mulched.');
  });

  it('changes a note, and deletes a note or a photo', async () => {
    const { fixture, el, api, page } = render(async () =>
      journal({ entries: [entry({ photos: [{ id: 'ph1', contentType: 'image/jpeg' }] })] }),
    );
    await settled(fixture);
    button(el, 'Edit').click();
    await settled(fixture);
    expect(page.edited).toBe('Earthed up the potatoes.');
    page.edited = 'Earthed up twice.';
    await page.saveEdit(page.journal()!.entries[0]!);
    expect(api.change).toHaveBeenCalledWith('g1', 'e1', { note: 'Earthed up twice.' });
    expect(page.editing()).toBeNull();

    el.querySelector<HTMLButtonElement>('button[aria-label^="Delete photo 1 from"]')!.click();
    await settled(fixture);
    expect(api.removePhoto).toHaveBeenCalledWith('g1', 'ph1');
    await page.remove(page.journal()!.entries[0]!);
    expect(api.remove).toHaveBeenCalledWith('g1', 'e1');
  });

  it('says when a change fails', async () => {
    const { fixture, el, api, page } = render(async () => journal());
    await settled(fixture);
    api.remove.mockRejectedValueOnce(new HttpErrorResponse({ status: 0 }));
    await page.remove(page.journal()!.entries[0]!);
    await settled(fixture);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Could not delete the entry; try when online',
    );
  });

  it('shows one bed’s journal when chosen', async () => {
    const { fixture, api, page } = render(async () => journal());
    await settled(fixture);
    await page.filterBy('b2');
    expect(api.list).toHaveBeenLastCalledWith('g1', { bedId: 'b2' });
    await page.filterBy('');
    expect(api.list).toHaveBeenLastCalledWith('g1', {});
  });
});
