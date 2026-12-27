import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { JournalApiService } from './journal-api.service';
import { PHOTO_LONGEST_SIDE, shrinkPhoto } from './shrink-photo';

function setup() {
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting()],
  });
  return {
    api: TestBed.inject(JournalApiService),
    http: TestBed.inject(HttpTestingController),
  };
}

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
    expect(write.request.body).toEqual({ writtenOn: '2026-06-03', note: 'Mulched.' });
    write.flush({ id: 'e1' });
    expect((await written).id).toBe('e1');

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
