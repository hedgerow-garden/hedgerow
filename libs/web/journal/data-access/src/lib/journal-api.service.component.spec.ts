import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { JournalApiService } from './journal-api.service';
import { JournalOfflineQueue, type QueuedNote } from './journal-offline.queue';
import { PHOTO_LONGEST_SIDE, shrinkPhoto } from './shrink-photo';

/** The queue's rows kept in memory instead of IndexedDB. */
class MemoryQueue extends JournalOfflineQueue {
  readonly rows = new Map<string, QueuedNote>();
  override async put(note: QueuedNote) {
    this.rows.set(note.body.id, note);
  }
  override async delete(id: string) {
    this.rows.delete(id);
  }
  override async listForGarden(gardenId: string) {
    return [...this.rows.values()]
      .filter((n) => n.gardenId === gardenId)
      .sort((a, b) => a.queuedAt - b.queuedAt);
  }
}

function setup() {
  const queue = new MemoryQueue();
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: JournalOfflineQueue, useValue: queue },
    ],
  });
  return {
    api: TestBed.inject(JournalApiService),
    http: TestBed.inject(HttpTestingController),
    queue,
  };
}

const offline = { status: 0, statusText: 'Unknown Error' };
/** Let the service's awaits run until it sends its next request. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const postTo = (url: string) => ({ method: 'POST', url });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('JournalApiService', () => {
  it('reads, writes, changes, and deletes entries with the session cookie', async () => {
    const { api, http } = setup();
    const listed = api.list('g1', { bedId: 'b1' });
    const list = http.expectOne('/api/gardens/g1/journal?bedId=b1');
    expect(list.request.withCredentials).toBe(true);
    list.flush({ myRole: 'owner', entries: [], sightings: [] });
    expect((await listed).myRole).toBe('owner');

    const written = api.write('g1', { writtenOn: '2026-06-03', note: 'Mulched.' });
    const write = http.expectOne({ method: 'POST', url: '/api/gardens/g1/journal' });
    expect(write.request.body).toEqual({
      id: expect.any(String),
      writtenOn: '2026-06-03',
      note: 'Mulched.',
    });
    write.flush({ id: 'e1' });
    expect(await written).toEqual({ id: 'e1' });

    const changed = api.change('g1', 'e1', { note: 'Mulched twice.' });
    http.expectOne({ method: 'PATCH', url: '/api/gardens/g1/journal/e1' }).flush({ id: 'e1' });
    await changed;

    const removed = api.remove('g1', 'e1');
    http.expectOne({ method: 'DELETE', url: '/api/gardens/g1/journal/e1' }).flush(null);
    await removed;
    http.verify();
  });

  it('sends a photo as the form field `photo`, and deletes one', async () => {
    const { api, http } = setup();
    const photo = new Blob(['jpeg'], { type: 'image/jpeg' });
    const added = api.addPhoto('g1', 'e1', photo);
    const upload = http.expectOne({ method: 'POST', url: '/api/gardens/g1/journal/e1/photos' });
    expect((upload.request.body as FormData).get('photo')).toBeInstanceOf(Blob);
    upload.flush({ id: 'e1', photos: [{ id: 'ph1', contentType: 'image/jpeg' }] });
    expect((await added).photos).toHaveLength(1);

    const removed = api.removePhoto('g1', 'ph1');
    http.expectOne({ method: 'DELETE', url: '/api/gardens/g1/journal/photos/ph1' }).flush(null);
    await removed;
    expect(api.photoUrl('g1', 'ph1')).toBe('/api/gardens/g1/journal/photos/ph1');
    http.verify();
  });
});

describe('JournalApiService offline (#542)', () => {
  it('keeps a note on the device when the server cannot be reached, and sends it later once', async () => {
    const { api, http, queue } = setup();
    const written = api.write(
      'g1',
      { writtenOn: '2026-06-03', note: 'First frost.' },
      { bedName: 'North', plantingName: null },
    );
    const first = http.expectOne(postTo('/api/gardens/g1/journal'));
    first.flush(null, offline);
    expect(await written).toBeNull();
    const [waiting] = await api.pending('g1');
    expect(waiting).toMatchObject({ bedName: 'North', body: { note: 'First frost.' } });

    const sending = api.send('g1');
    await settle();
    const again = http.expectOne(postTo('/api/gardens/g1/journal'));
    expect(again.request.body).toEqual(first.request.body);
    again.flush({ id: waiting?.body.id });
    expect(await sending).toBe(1);
    expect(queue.rows.size).toBe(0);
    http.verify();
  });

  it('throws a refusal instead of keeping the note', async () => {
    const { api, http, queue } = setup();
    const written = api.write('g1', { writtenOn: '2026-06-03', note: 'x' });
    http
      .expectOne(postTo('/api/gardens/g1/journal'))
      .flush(
        { error: { code: 'NOT_FOUND', message: 'Planting not found' } },
        { status: 404, statusText: 'Not Found' },
      );
    await expect(written).rejects.toMatchObject({ status: 404 });
    expect(queue.rows.size).toBe(0);
  });

  it('marks a refused note with the reason and keeps it, and stops at an unreachable server', async () => {
    const { api, http, queue } = setup();
    const note = (id: string, queuedAt: number): QueuedNote => ({
      gardenId: 'g1',
      body: { id, writtenOn: '2026-06-03', note: id },
      bedName: null,
      plantingName: null,
      queuedAt,
    });
    await queue.put(note('n1', 1));
    await queue.put(note('n2', 2));
    await queue.put(note('n3', 3));
    const sending = api.send('g1');
    await settle();
    http
      .expectOne(postTo('/api/gardens/g1/journal'))
      .flush(
        { error: { code: 'NOT_FOUND', message: 'Planting not found' } },
        { status: 404, statusText: 'Not Found' },
      );
    await settle();
    http.expectOne(postTo('/api/gardens/g1/journal')).flush(null, offline);
    expect(await sending).toBe(0);
    http.verify();
    expect(queue.rows.get('n1')?.failedMessage).toBe('Planting not found');

    // A refusal without the API's reason still says the note was refused.
    await queue.put(note('n0', 0));
    const bare = api.send('g1');
    await settle();
    http
      .expectOne(postTo('/api/gardens/g1/journal'))
      .flush(null, { status: 400, statusText: 'Bad' });
    await settle();
    http.expectOne(postTo('/api/gardens/g1/journal')).flush(null, offline);
    await bare;
    expect(queue.rows.get('n0')?.failedMessage).toBe('The note was refused');
    expect(queue.rows.get('n2')?.failedMessage).toBeUndefined();

    // A refused note is not sent again; it waits until it is discarded.
    const next = api.send('g1');
    await settle();
    http.expectOne(postTo('/api/gardens/g1/journal')).flush({ id: 'n2' });
    await settle();
    http.expectOne(postTo('/api/gardens/g1/journal')).flush({ id: 'n3' });
    expect(await next).toBe(2);
    await api.discard('n1');
    expect((await api.pending('g1')).map((n) => n.body.id)).toEqual(['n0']);
    http.verify();
  });
});

describe('shrinkPhoto', () => {
  function stubImage(width: number, height: number, toBlob: Blob | null = new Blob(['x'])) {
    const close = vi.fn();
    const createImageBitmap = vi.fn(async () => ({ width, height, close }));
    vi.stubGlobal('createImageBitmap', createImageBitmap);
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage,
    } as unknown as CanvasRenderingContext2D);
    const blob = vi
      .spyOn(HTMLCanvasElement.prototype, 'toBlob')
      .mockImplementation((done) => done(toBlob));
    return { close, createImageBitmap, drawImage, blob };
  }

  it('turns the photo the way it was taken and shrinks its longest side to 1600 px as a JPEG', async () => {
    const image = stubImage(4000, 3000);
    const file = new Blob(['raw']);
    await shrinkPhoto(file);
    expect(image.createImageBitmap).toHaveBeenCalledWith(file, { imageOrientation: 'from-image' });
    expect(image.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, PHOTO_LONGEST_SIDE, 1200);
    expect(image.blob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.85);
    expect(image.close).toHaveBeenCalled();
  });

  it('never enlarges a small photo', async () => {
    const image = stubImage(800, 600);
    await shrinkPhoto(new Blob(['raw']));
    expect(image.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 800, 600);
  });

  it('throws when the browser cannot make the JPEG', async () => {
    const image = stubImage(800, 600, null);
    await expect(shrinkPhoto(new Blob(['raw']))).rejects.toThrow(
      'This browser cannot prepare photos',
    );
    expect(image.close).toHaveBeenCalled();
  });
});
