import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SwPush } from '@angular/service-worker';
import type { TodayDto } from '@hedgerow/shared-types';
import { NEVER } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AuthApiService } from '@hedgerow/web-shared-data-access';
import { GardensApiService } from '@hedgerow/web-gardens-data-access';
import { RemindersApiService } from '@hedgerow/web-care-data-access';
import { NotificationsApiService } from '@hedgerow/web-today-data-access';
import { TodayPage } from './today.page';
import { settled } from '@hedgerow/web-shared-ui/testing';

const alert = (over: Partial<NonNullable<TodayDto['alerts']>[number]> = {}) => ({
  gardenId: 'g1',
  gardenName: 'Home',
  kind: 'frost' as const,
  date: '2026-11-18',
  tempC: -2,
  plantings: [{ name: 'Tomato', bedName: 'North' }],
  ...over,
});

async function render(
  today: TodayDto | (() => TodayDto),
  units: 'metric' | 'imperial' = 'metric',
  role = 'owner',
) {
  const gardens = {
    listAll: async () => ({
      items: [{ id: 'g1', myRole: role }],
      page: 1,
      pageSize: 100,
      totalCount: 1,
    }),
    today: async () => (typeof today === 'function' ? today() : today),
    coverBed: vi.fn(async () => undefined),
    uncoverBed: vi.fn(async () => undefined),
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: GardensApiService, useValue: gardens },
      { provide: RemindersApiService, useValue: {} },
      { provide: AuthApiService, useValue: { units: signal(units) } },
      {
        provide: NotificationsApiService,
        useValue: { settings: async () => ({ emailDigest: false, pushDevices: 0 }) },
      },
      { provide: SwPush, useValue: { isEnabled: false, subscription: NEVER } },
    ],
  });
  const fixture = TestBed.createComponent(TodayPage);
  fixture.autoDetectChanges();
  await settled(fixture);
  const el: HTMLElement = fixture.nativeElement;
  const click = async (label: string) => {
    el.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click();
    await settled(fixture);
  };
  return { el, text: () => el.textContent.replace(/\s+/g, ' '), gardens, click };
}

describe('TodayPage tasks', () => {
  it('labels a task with the member who looks after its bed (#306)', async () => {
    const task = {
      gardenId: 'g1',
      gardenName: 'Home',
      kind: 'dueToday' as const,
      title: 'Water Kale',
      bedName: 'North',
    };
    const view = await render({
      tasks: [
        { ...task, assignee: { userId: '00000000-0000-4000-8000-000000000002', name: 'Ann' } },
        { ...task, title: 'Water Basil' },
      ],
      gardens: [{ id: 'g1', overdue: 0, thisWeek: 0 }],
    });
    const rows = [...view.el.querySelectorAll('li.row')].map((r) =>
      r.textContent.replace(/\s+/g, ' ').trim(),
    );
    expect(rows).toEqual([
      'Water Kale North · Due today · Looked after by Ann',
      'Water Basil North · Due today',
    ]);
  });
});

describe('TodayPage weather', () => {
  it('shows frost and heat ahead, soonest first, in the member’s units', async () => {
    const view = await render({
      tasks: [],
      gardens: [],
      alerts: [
        alert({
          kind: 'heat',
          date: '2026-11-20',
          tempC: 31,
          plantings: [{ name: 'Lettuce', bedName: null }],
        }),
        alert(),
      ],
    });
    const rows = [...view.el.querySelectorAll('.weather-alert')].map((r) =>
      r.textContent.replace(/\s+/g, ' ').trim(),
    );
    expect(rows).toEqual([
      'Frost likely Wed, Nov 18 (low -2 °C)Home: Cover Tomato (North)',
      'Heat Fri, Nov 20 (high 31 °C)Home: Shade and water Lettuce',
    ]);
    // Weather alone is something to see, not "nothing to do".
    expect(view.text()).not.toContain('Nothing to do today');
  });

  it('shows no weather section without alerts, nor for a Today cached before alerts existed', async () => {
    const view = await render({ tasks: [], gardens: [] }, 'imperial');
    expect(view.el.querySelector('.weather-alerts')).toBeNull();
    expect(view.text()).toContain('Nothing to do today');
  });

  describe('frost covers (#315)', () => {
    const BED = '00000000-0000-4000-8000-000000000001';
    const atRisk = alert({ plantings: [{ name: 'Tomato', bedName: 'North', bedId: BED }] });
    const covered = alert({ plantings: [], covered: [{ bedId: BED, bedName: 'North' }] });

    it('marks a bed covered for the frost night, then says every bed is covered', async () => {
      let current = atRisk;
      const view = await render(() => ({ tasks: [], gardens: [], alerts: [current] }));
      current = covered;
      await view.click('Mark North covered for this frost');
      expect(view.gardens.coverBed).toHaveBeenCalledWith('g1', { bedId: BED, date: '2026-11-18' });
      expect(view.text()).toContain('Home: every bed at risk is covered.');
      expect(view.text()).toContain('North is covered.');
    });

    it('takes a cover back with Undo', async () => {
      let current = covered;
      const view = await render(() => ({ tasks: [], gardens: [], alerts: [current] }));
      current = atRisk;
      await view.click('Undo: North covered');
      expect(view.gardens.uncoverBed).toHaveBeenCalledWith('g1', {
        bedId: BED,
        date: '2026-11-18',
      });
      expect(view.text()).toContain('Home: Cover Tomato (North)');
    });

    it('offers no cover buttons to a viewer, nor on a heat alert', async () => {
      const viewer = await render({ tasks: [], gardens: [], alerts: [atRisk] }, 'metric', 'viewer');
      expect(viewer.el.querySelector('[aria-label^="Mark North covered"]')).toBeNull();
      TestBed.resetTestingModule();
      const heat = await render({
        tasks: [],
        gardens: [],
        alerts: [{ ...atRisk, kind: 'heat', tempC: 38 }],
      });
      expect(heat.el.querySelector('[aria-label^="Mark North covered"]')).toBeNull();
    });

    it('says so when a cover cannot be saved', async () => {
      const view = await render({ tasks: [], gardens: [], alerts: [atRisk] });
      view.gardens.coverBed.mockRejectedValueOnce(new Error('offline'));
      await view.click('Mark North covered for this frost');
      expect(view.el.querySelector('.error')?.textContent).toContain('Could not save the cover');
    });
  });
});
