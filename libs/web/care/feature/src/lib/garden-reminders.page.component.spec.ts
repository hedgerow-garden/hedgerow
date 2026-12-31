import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { AuthApiService } from '@hedgerow/web-shared-data-access';
import { settled } from '@hedgerow/web-shared-ui/testing';
import { GardenRemindersPage } from './garden-reminders.page';
import { PlantingsApiService } from '@hedgerow/web-plantings-data-access';
import { RemindersApiService } from '@hedgerow/web-care-data-access';
import type { ClientReminderList } from '@hedgerow/web-care-data-access';
import { GardensApiService } from '@hedgerow/web-gardens-data-access';
import type { DoneTaskDto } from '@hedgerow/shared-types';

const scout = {
  plantingId: 'b1',
  kind: 'scout' as const,
  dueOn: '2026-06-01',
  urgency: 'dueToday' as const,
  intervalDays: 7,
  plantId: '',
  commonName: 'Aphids, Flea beetles',
  species: '',
  cultivar: null,
  plantType: 'vegetable' as const,
  status: 'active' as const,
  required: true,
  rainNote: null,
  bedId: 'b1',
  bedName: 'North',
  pests: [
    { id: 'aphids', name: 'Aphids' },
    { id: 'flea-beetles', name: 'Flea beetles' },
  ],
};
const list = (over: Partial<ClientReminderList> = {}): ClientReminderList => ({
  gardenId: 'g1',
  asOf: '2026-06-01',
  myRole: 'owner',
  outlookOn: null,
  items: [scout],
  ignoredPests: [],
  ...over,
});

const members = [
  { userId: 'u1', email: 'owner@example.com', displayName: 'Olive', role: 'owner' as const },
  { userId: 'u2', email: 'ann@example.com', displayName: null, role: 'collaborator' as const },
];
const watered = {
  kind: 'water' as const,
  commonName: 'Tomato',
  bedName: 'North',
  doneOn: '2026-05-30',
  doneBy: 'Ann',
};

async function render(
  first: ClientReminderList,
  after: ClientReminderList,
  done: DoneTaskDto[] = [],
  doneHasMore = false,
) {
  const ignorePest = vi.fn(async () => after);
  const assignBed = vi.fn(async () => after);
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      {
        provide: ActivatedRoute,
        useValue: { snapshot: { paramMap: convertToParamMap({ id: 'g1' }) } },
      },
      {
        provide: RemindersApiService,
        useValue: {
          list: async () => first,
          ignorePest,
          assignBed,
          recentlyDone: async () => ({ items: done, hasMore: doneHasMore }),
        },
      },
      { provide: GardensApiService, useValue: { members: async () => members } },
      { provide: PlantingsApiService, useValue: { list: async () => ({ plantings: [{}] }) } },
      { provide: AuthApiService, useValue: { units: signal('imperial') } },
    ],
  });
  const fixture = TestBed.createComponent(GardenRemindersPage);
  fixture.autoDetectChanges();
  await settled(fixture);
  return { fixture, el: fixture.nativeElement as HTMLElement, ignorePest, assignBed };
}

describe('GardenRemindersPage pests', () => {
  it('marks a Scout task’s pest not a problem here, then lists it to show again', async () => {
    const after = list({
      items: [{ ...scout, commonName: 'Flea beetles', pests: [scout.pests[1]!] }],
      ignoredPests: [{ id: 'aphids', name: 'Aphids' }],
    });
    const { fixture, el, ignorePest } = await render(list(), after);
    expect(el.textContent).toContain('Aphids, Flea beetles');
    el.querySelector<HTMLButtonElement>('[aria-label="Not a problem here: Aphids"]')!.click();
    await settled(fixture);
    expect(ignorePest).toHaveBeenCalledWith('g1', 'aphids', false);
    const ignored = el.querySelector('[aria-labelledby="ignored-pests-heading"]')!;
    expect(ignored.textContent).toContain('Aphids');
    ignored.querySelector<HTMLButtonElement>('[aria-label="Show again: Aphids"]')!.click();
    await settled(fixture);
    expect(ignorePest).toHaveBeenLastCalledWith('g1', 'aphids', true);
  });

  it('links Found to the bed, naming the pest, to record a sighting', async () => {
    const { el } = await render(list(), list());
    const found = el.querySelector<HTMLAnchorElement>('[aria-label="Found Aphids in North"]')!;
    expect(found.getAttribute('href')).toBe('/gardens/g1/layout/beds/b1?pest=aphids');
  });

  it('offers no pest buttons to a viewer', async () => {
    const viewer = list({ myRole: 'viewer', ignoredPests: [{ id: 'cpb', name: 'Beetle' }] });
    const { el } = await render(viewer, viewer);
    expect(el.querySelector('[aria-label^="Not a problem here"]')).toBeNull();
    expect(el.querySelector('[aria-label^="Found"]')).toBeNull();
    expect(el.querySelector('[aria-label^="Show again"]')).toBeNull();
    expect(el.textContent).toContain('Beetle');
  });

  it('says so when the change cannot be saved', async () => {
    const { fixture, el, ignorePest } = await render(list(), list());
    ignorePest.mockRejectedValueOnce(new Error('offline'));
    el.querySelector<HTMLButtonElement>('[aria-label="Not a problem here: Aphids"]')!.click();
    await settled(fixture);
    expect(el.querySelector('.error')?.textContent).toContain('try when online');
  });
});

describe('GardenRemindersPage household (#306)', () => {
  it('chooses who looks after a bed, and back to everyone', async () => {
    const ann = { userId: 'u2', name: 'ann@example.com' };
    const after = list({ items: [{ ...scout, assignee: ann }] });
    const { fixture, el, assignBed } = await render(list(), after);
    const select = el.querySelector<HTMLSelectElement>('label.assignee select')!;
    expect([...select.options].map((o) => o.textContent?.trim())).toEqual([
      'Everyone',
      'Olive',
      'ann@example.com',
    ]);
    select.value = 'u2';
    select.dispatchEvent(new Event('change'));
    await settled(fixture);
    expect(assignBed).toHaveBeenCalledWith('g1', 'b1', 'u2');
    expect(el.querySelector<HTMLSelectElement>('label.assignee select')!.value).toBe('u2');
    select.value = '';
    select.dispatchEvent(new Event('change'));
    await settled(fixture);
    expect(assignBed).toHaveBeenLastCalledWith('g1', 'b1', null);
  });

  it('says so when who looks after a bed cannot be changed', async () => {
    const { fixture, el, assignBed } = await render(list(), list());
    assignBed.mockRejectedValueOnce(new Error('offline'));
    const select = el.querySelector<HTMLSelectElement>('label.assignee select')!;
    select.value = 'u2';
    select.dispatchEvent(new Event('change'));
    await settled(fixture);
    expect(el.querySelector('.error')?.textContent).toContain(
      'Could not change who looks after the bed',
    );
  });

  it('shows a viewer who looks after a bed, without the choice', async () => {
    const viewer = list({
      myRole: 'viewer',
      items: [{ ...scout, assignee: { userId: 'u2', name: 'Ann' } }],
    });
    const { el } = await render(viewer, viewer);
    expect(el.querySelector('label.assignee')).toBeNull();
    expect(el.textContent).toContain('Looked after by Ann');
  });

  it('lists what was done lately, and by whom', async () => {
    const scouted = { ...watered, kind: 'scout' as const, commonName: null, doneBy: null };
    const { el } = await render(list(), list(), [watered, scouted]);
    const rows = [...el.querySelectorAll('.done-tasks tbody tr')].map((tr) =>
      [...tr.querySelectorAll('td')].map((td) => td.textContent?.trim()),
    );
    expect(rows.map(([task, bed, , by]) => [task, bed, by])).toEqual([
      ['Watered Tomato', 'North', 'Ann'],
      ['Scouted for pests', 'North', ''],
    ]);
    expect(el.textContent).not.toContain('only the newest are shown');
  });

  it('says when the done list holds only the newest tasks', async () => {
    const { el } = await render(list(), list(), [watered], true);
    expect(el.querySelector('.done-tasks + p')?.textContent).toContain('only the newest are shown');
  });
});
