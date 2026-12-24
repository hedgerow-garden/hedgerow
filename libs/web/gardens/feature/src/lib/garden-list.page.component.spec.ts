import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import type { GardenSummaryDto, TodayDto } from '@hedgerow/shared-types';
import { describe, expect, it, vi } from 'vitest';
import { GardenListPage } from './garden-list.page';
import { GardensApiService } from '@hedgerow/web-gardens-data-access';
import { settled } from '@hedgerow/web-shared-ui/testing';
import { PlaceMap } from './place-map';
import { PlacePin } from './place-pin';

const garden = (over: Partial<GardenSummaryDto> = {}): GardenSummaryDto => ({
  id: 'g1',
  name: 'Home',
  hardinessZone: 6,
  myRole: 'owner',
  bedCount: 2,
  placementCount: 3,
  plan: {
    lengthInches: 240,
    widthInches: 120,
    beds: [
      { x: 12, y: 12, w: 96, h: 48 },
      { x: 120, y: 12, w: 48, h: 96 },
    ],
  },
  ...over,
});

async function render(gardens: GardenSummaryDto[], today: TodayDto | Error | Promise<TodayDto>) {
  const create = vi.fn(async (body: { name: string }) => ({
    ...garden({ id: 'new', name: body.name, bedCount: 0, placementCount: 0 }),
    lengthInches: 240,
    widthInches: 120,
  }));
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      {
        provide: GardensApiService,
        useValue: {
          listAll: async () => ({
            items: gardens,
            page: 1,
            pageSize: 20,
            totalCount: gardens.length,
          }),
          today: async () => {
            if (today instanceof Error) throw today;
            return today;
          },
          create,
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(GardenListPage);
  fixture.autoDetectChanges();
  await settled(fixture);
  const el: HTMLElement = fixture.nativeElement;
  const text = () => el.textContent.replace(/\s+/g, ' ');
  const button = (label: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent.trim() === label);
  return { el, text, fixture, create, button };
}

describe('GardenListPage property cards', () => {
  it('draws a small plan of the property and its beds', async () => {
    const view = await render([garden()], { tasks: [], gardens: [] });
    const thumb = view.el.querySelector('svg.garden-thumb')!;
    expect(thumb.getAttribute('viewBox')).toBe('0 0 240 120');
    expect(thumb.querySelectorAll('.garden-thumb-bed')).toHaveLength(2);
    expect(view.text()).toContain('3 plants in beds');
  });

  it("names each property's most urgent task", async () => {
    const view = await render([garden(), garden({ id: 'g2', name: 'Allotment' })], {
      tasks: [
        { gardenId: 'g1', gardenName: 'Home', kind: 'thisWeek', title: 'Sow peas', bedName: null },
        {
          gardenId: 'g1',
          gardenName: 'Home',
          kind: 'overdue',
          title: 'Water tomato',
          bedName: 'North',
        },
      ],
      gardens: [{ id: 'g1', overdue: 1, thisWeek: 1 }],
    });
    expect(view.text()).toContain('Overdue: Water tomato · North');
    expect(view.text()).not.toContain('Sow peas');
    expect(view.el.querySelectorAll('.garden-next')).toHaveLength(1);
  });

  it('lists properties before Today answers, then adds its counts', async () => {
    let answer!: (today: TodayDto) => void;
    const view = await render([garden()], new Promise<TodayDto>((resolve) => (answer = resolve)));
    expect(view.text()).toContain('Home');
    expect(view.text()).not.toContain('overdue');
    answer({ tasks: [], gardens: [{ id: 'g1', overdue: 2, thisWeek: 0 }] });
    await settled(view.fixture);
    expect(view.text()).toContain('2 overdue');
  });

  it('still lists properties when Today cannot load, and older summaries without a plan', async () => {
    const view = await render([garden({ plan: undefined })], new Error('offline'));
    expect(view.text()).toContain('Home');
    expect(view.el.querySelector('svg.garden-thumb')).toBeNull();
    expect(view.el.querySelector('.garden-next')).toBeNull();
  });

  it('offers the guided setup for a first property, and opens it', async () => {
    const view = await render([garden()], { tasks: [], gardens: [] });
    expect(view.text()).not.toContain('Next: set up your new property');
    view.fixture.componentInstance.setUpId.set('g1');
    await settled(view.fixture);
    expect(view.text()).toContain('Next: set up your new property');
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    [...view.el.querySelectorAll('button')]
      .find((b) => b.textContent.trim() === 'Start setup')!
      .click();
    expect(navigate).toHaveBeenCalledWith(['/gardens', 'g1', 'welcome']);
  });
});

describe('GardenListPage without a findable address (#506)', () => {
  it('creates a property with no location, and says the climate is typed in', async () => {
    const view = await render([], { tasks: [], gardens: [] });
    const submit = () => view.el.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(submit().disabled).toBe(true);
    view.button('Create it without a location')!.click();
    await settled(view.fixture);
    expect(view.text()).toContain('Enter the zone and frost dates on the property');
    expect(submit().disabled).toBe(false);
    view.fixture.componentInstance.name = 'Off the map';
    await view.fixture.componentInstance.create();
    expect(view.create).toHaveBeenCalledWith(
      expect.not.objectContaining({ place: expect.anything() }),
    );
    expect(view.create.mock.calls[0]?.[0]).toMatchObject({ name: 'Off the map' });
  });

  it('can go back to adding a location after choosing none', async () => {
    const view = await render([], { tasks: [], gardens: [] });
    view.button('Create it without a location')!.click();
    await settled(view.fixture);
    view.button('Add a location after all')!.click();
    await settled(view.fixture);
    expect(view.fixture.componentInstance.canCreate()).toBe(false);
  });

  it('shows a pinned spot on the map to confirm, like a found address', async () => {
    const view = await render([], { tasks: [], gardens: [] });
    view.button('Pin it on a map')!.click();
    await settled(view.fixture);
    const pinMap = view.fixture.debugElement.query(By.directive(PlacePin));
    expect(pinMap).not.toBeNull();
    (pinMap.componentInstance as PlacePin).picked.emit({
      formattedAddress: 'Pin near Little Hamlet',
      latitude: 52.1,
      longitude: -1.2,
      placeId: 'pin:52.10000,-1.20000',
      postalCode: null,
      countryCode: 'GB',
    });
    await settled(view.fixture);
    expect(view.fixture.debugElement.query(By.directive(PlacePin))).toBeNull();
    const placeMap = view.fixture.debugElement.query(By.directive(PlaceMap));
    expect(placeMap.nativeElement.querySelector('.garden-map').dataset.latitude).toBe('52.1');
    expect(view.fixture.componentInstance.selected()?.placeId).toBe('pin:52.10000,-1.20000');
    // The property is created only once the household has seen it on the map.
    expect(view.fixture.componentInstance.canCreate()).toBe(false);
    (placeMap.componentInstance as PlaceMap).status.emit('ready');
    expect(view.fixture.componentInstance.canCreate()).toBe(true);
  });

  it('will not create at a place whose map could not show', async () => {
    const view = await render([], { tasks: [], gardens: [] });
    view.fixture.componentInstance.choose({
      formattedAddress: '1 Main St',
      latitude: 38.9,
      longitude: -77,
      placeId: 'p1',
      postalCode: null,
      countryCode: 'US',
    });
    await settled(view.fixture);
    const placeMap = view.fixture.debugElement.query(By.directive(PlaceMap));
    (placeMap.componentInstance as PlaceMap).status.emit('unavailable');
    await settled(view.fixture);
    expect(view.text()).toContain('The map is unavailable.');
    expect(view.fixture.componentInstance.canCreate()).toBe(false);
  });
});
