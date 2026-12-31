import { describe, expect, it } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { localIso } from '@hedgerow/web-shared-util';
import { SeedPacketsApiService } from './seed-packets-api.service';

describe('SeedPacketsApiService', () => {
  it('lists, adds, changes, and deletes packets for the member’s today, with the session cookie', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const api = TestBed.inject(SeedPacketsApiService);
    const http = TestBed.inject(HttpTestingController);
    const asOf = localIso();

    const listed = api.list('g1');
    const list = http.expectOne(`/api/gardens/g1/seed-packets?asOf=${asOf}`);
    expect(list.request.withCredentials).toBe(true);
    list.flush({ myRole: 'owner', packets: [] });
    expect((await listed).myRole).toBe('owner');

    const added = api.add('g1', { plantId: 'p1', grams: 2 });
    const add = http.expectOne({
      method: 'POST',
      url: `/api/gardens/g1/seed-packets?asOf=${asOf}`,
    });
    expect(add.request.body).toEqual({ plantId: 'p1', grams: 2 });
    add.flush({ id: 's1' });
    expect((await added).id).toBe('s1');

    const changed = api.change('g1', 's1', { seeds: 10 });
    http
      .expectOne({ method: 'PATCH', url: `/api/gardens/g1/seed-packets/s1?asOf=${asOf}` })
      .flush({ id: 's1' });
    await changed;

    const removed = api.remove('g1', 's1');
    const remove = http.expectOne({ method: 'DELETE', url: '/api/gardens/g1/seed-packets/s1' });
    expect(remove.request.withCredentials).toBe(true);
    remove.flush(null);
    await removed;
    http.verify();
  });
});
