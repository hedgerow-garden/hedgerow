import { describe, expect, it } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { VarietiesApiService } from './varieties-api.service';

describe('VarietiesApiService', () => {
  it('lists, adds, changes, and deletes varieties with the session cookie', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const api = TestBed.inject(VarietiesApiService);
    const http = TestBed.inject(HttpTestingController);

    const listed = api.list('g1');
    const list = http.expectOne('/api/gardens/g1/varieties');
    expect(list.request.withCredentials).toBe(true);
    list.flush({ myRole: 'owner', varieties: [] });
    expect((await listed).myRole).toBe('owner');

    const added = api.add('g1', { plantId: 'p1', name: 'Cork' });
    const add = http.expectOne({ method: 'POST', url: '/api/gardens/g1/varieties' });
    expect(add.request.body).toEqual({ plantId: 'p1', name: 'Cork' });
    add.flush({ id: 'v1' });
    expect((await added).id).toBe('v1');

    const changed = api.change('g1', 'v1', { daysToMaturity: 60 });
    http.expectOne({ method: 'PATCH', url: '/api/gardens/g1/varieties/v1' }).flush({ id: 'v1' });
    await changed;

    const removed = api.remove('g1', 'v1');
    const remove = http.expectOne({ method: 'DELETE', url: '/api/gardens/g1/varieties/v1' });
    expect(remove.request.withCredentials).toBe(true);
    remove.flush(null);
    await removed;
    http.verify();
  });
});
