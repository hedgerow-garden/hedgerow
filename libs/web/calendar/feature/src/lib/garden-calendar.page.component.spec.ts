import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import type {
  CalendarDto,
  CalendarEntryDto,
  FavoriteListItemDto,
  PlantSummaryDto,
  PlantingDto,
  PropertyAreaDto,
  SeasonalWindowDto,
} from '@hedgerow/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FavoritesApiService, PlantsApiService } from '@hedgerow/web-catalog-data-access';
import { PlantPicker } from '@hedgerow/web-catalog-feature-plant-picker';
import { CalendarApiService } from '@hedgerow/web-calendar-data-access';
import { GardensApiService } from '@hedgerow/web-gardens-data-access';
import { PlantingsApiService } from '@hedgerow/web-plantings-data-access';
import { planting } from '@hedgerow/web-plantings-data-access/testing';
import { settled } from '@hedgerow/web-shared-ui/testing';
import { GardenCalendarPage } from './garden-calendar.page';

// Open all year, so "in a start window this week" holds on any day the tests run.
const allYear: SeasonalWindowDto = {
  earliest: { month: 1, day: 1 },
  latest: { month: 12, day: 31 },
  wrapsYear: false,
};

const entry = (over: Partial<CalendarEntryDto> = {}): CalendarEntryDto => ({
  plantId: 'tomato',
  commonName: 'Tomato',
  species: 'Solanum lycopersicum',
  cultivar: null,
  plantType: 'vegetable',
  status: 'active',
  zoneMin: 3,
  zoneMax: 11,
  zoneMismatch: null,
  windows: { indoorStart: null, outdoorSow: null, transplant: null, fallSow: null, harvest: null },
  planned: true,
  planted: false,
  ...over,
});

const calendar = (over: Partial<CalendarDto> = {}): CalendarDto => ({
  gardenId: 'g1',
  myRole: 'owner',
  windowsAvailable: true,
  hardinessZone: 6,
  lastFrost: { month: 4, day: 15 },
  firstFrost: { month: 10, day: 15 },
  entries: [entry()],
  seasonYear: 2026,
  currentSeasonYear: 2026,
  page: 1,
  pageSize: 100,
  total: 1,
  ...over,
});

const plant = (over: Partial<PlantSummaryDto>): PlantSummaryDto =>
  ({
    cultivar: null,
    species: '',
    zoneMin: 3,
    zoneMax: 9,
    spacingInches: 12,
    illustrationUrl: null,
    ...over,
  }) as PlantSummaryDto;

interface Stubs {
  cal?: CalendarDto;
  plantings?: PlantingDto[];
  areas?: PropertyAreaDto[];
  add?: () => Promise<CalendarDto>;
}

async function render(stubs: Stubs = {}) {
  const api = {
    get: vi.fn(async () => stubs.cal ?? calendar()),
    add: vi.fn(stubs.add ?? (async () => calendar())),
    remove: vi.fn(async () => undefined),
  };
  const plantingsApi = {
    list: vi.fn(async () => ({ plantings: stubs.plantings ?? [] })),
    create: vi.fn(async () => planting()),
    update: vi.fn(async () => planting()),
  };
  const favorites: FavoriteListItemDto[] = [
    { favoriteId: 'f1', plant: plant({ id: 'basil', commonName: 'Basil', plantType: 'herb' }) },
  ] as FavoriteListItemDto[];
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: CalendarApiService, useValue: api },
      { provide: PlantingsApiService, useValue: plantingsApi },
      { provide: GardensApiService, useValue: { areas: async () => stubs.areas ?? [] } },
      { provide: FavoritesApiService, useValue: { list: async () => ({ items: favorites }) } },
      { provide: PlantsApiService, useValue: {} },
      {
        provide: ActivatedRoute,
        useValue: { snapshot: { paramMap: convertToParamMap({ id: 'g1' }) } },
      },
    ],
  });
  const fixture = TestBed.createComponent(GardenCalendarPage);
  fixture.autoDetectChanges();
  await settled(fixture);
  const el: HTMLElement = fixture.nativeElement;
  const text = () => el.textContent.replace(/\s+/g, ' ');
  const labelled = (label: string) =>
    el.querySelector<HTMLElement>(`[aria-label="${label}"]`) ?? undefined;
  const button = (name: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent.trim() === name);
  const picker = () =>
    fixture.debugElement.query(By.directive(PlantPicker))?.componentInstance as
      PlantPicker | undefined;
  const click = async (target: HTMLElement | undefined) => {
    target!.click();
    await settled(fixture);
  };
  return { fixture, el, text, labelled, button, picker, click, api, plantingsApi };
}

describe('GardenCalendarPage', () => {
  // The fixture's season is 2026: "today" must fall in it, whatever day the
  // tests run. Only Date is faked, so Angular's own timers still run.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 4, 10));
  });
  afterEach(() => vi.useRealTimers());

  it('lets a viewer read the calendar but not change it', async () => {
    const view = await render({ cal: calendar({ myRole: 'viewer' }) });
    expect(view.text()).toContain('Tomato');
    expect(view.picker()).toBeUndefined();
    expect(view.labelled('Remove Tomato')).toBeUndefined();
  });

  it('says why there are no windows until both frost dates are set', async () => {
    const view = await render({ cal: calendar({ windowsAvailable: false }) });
    expect(view.text()).toContain('Windows cannot be produced until both last frost');
  });

  it('records a sowing today for a crop in its start window', async () => {
    const view = await render({
      cal: calendar({ entries: [entry({ windows: { ...entry().windows, outdoorSow: allYear } })] }),
    });
    await view.click(view.button('Record planting'));
    expect(view.plantingsApi.create).toHaveBeenCalledWith('g1', {
      plantId: 'tomato',
      plantedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      startMethod: 'direct_seed',
    });
    expect(view.api.get).toHaveBeenCalledTimes(2);
  });

  it('sends a recorded planting with no bed to the plan', async () => {
    const view = await render({
      cal: calendar({ entries: [entry({ windows: { ...entry().windows, outdoorSow: allYear } })] }),
      plantings: [planting({ plantId: 'tomato', bedId: null })],
    });
    expect(view.button('Record planting')).toBeUndefined();
    const link = [...view.el.querySelectorAll('a')].find((a) =>
      a.textContent.includes('Place in a bed'),
    );
    expect(link?.getAttribute('href')).toBe('/gardens/g1/layout');
  });

  it('plans a picked crop with no date for the day its window offers', async () => {
    const view = await render({
      cal: calendar({ entries: [entry({ windows: { ...entry().windows, outdoorSow: allYear } })] }),
      plantings: [planting({ id: 'p9', plantId: 'tomato', plantedOn: null, plannedOn: null })],
    });
    const plan = view.el.querySelector<HTMLButtonElement>('[aria-label^="Plan Tomato for "]');
    await view.click(plan!);
    expect(view.plantingsApi.update).toHaveBeenCalledWith('g1', 'p9', {
      plannedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
  });

  it('filters by type, and says so when nothing matches', async () => {
    const view = await render({
      cal: calendar({
        entries: [entry(), entry({ plantId: 'mint', commonName: 'Mint', plantType: 'herb' })],
      }),
    });
    const select = view.el.querySelector<HTMLSelectElement>('select[name="plantTypeFilter"]')!;
    select.value = 'herb';
    select.dispatchEvent(new Event('change'));
    await settled(view.fixture);
    expect(view.text()).toContain('Mint');
    expect(view.text()).not.toContain('Tomato');
    select.value = 'tree';
    select.dispatchEvent(new Event('change'));
    await settled(view.fixture);
    expect(view.text()).toContain('No plants match this type.');
    await view.click(view.button('Clear filter'));
    expect(view.text()).toContain('Tomato');
  });

  it('shows next season when picked, and adds a crop to that season', async () => {
    const view = await render();
    const season = view.el.querySelector<HTMLSelectElement>('select[name="season"]')!;
    season.value = '2027';
    season.dispatchEvent(new Event('change'));
    await settled(view.fixture);
    expect(view.api.get).toHaveBeenLastCalledWith('g1', 1, 100, 2027);
    expect(view.plantingsApi.list).toHaveBeenLastCalledWith('g1', 2027);
    view
      .picker()!
      .results.emit([plant({ id: 'kale', commonName: 'Kale', plantType: 'vegetable' })]);
    await settled(view.fixture);
    await view.click(view.labelled('Add Kale'));
    expect(view.api.add).toHaveBeenCalledWith('g1', { plantId: 'kale', seasonYear: 2027 });
  });

  it('offers only search results one of the property’s areas takes', async () => {
    const hits = [
      plant({ id: 'kale', commonName: 'Kale', plantType: 'vegetable' }),
      plant({ id: 'apple', commonName: 'Apple', plantType: 'tree' }),
    ];
    const vegetableOnly = await render();
    vegetableOnly.picker()!.results.emit(hits);
    await settled(vegetableOnly.fixture);
    expect(vegetableOnly.labelled('Add Kale')).toBeDefined();
    expect(vegetableOnly.labelled('Add Apple')).toBeUndefined();

    TestBed.resetTestingModule();
    const withOrchard = await render({ areas: [{ kind: 'fruit' } as PropertyAreaDto] });
    withOrchard.picker()!.results.emit(hits);
    await settled(withOrchard.fixture);
    expect(withOrchard.labelled('Add Apple')).toBeDefined();
  });

  it('adds a crop from favorites', async () => {
    const view = await render();
    await view.click(view.button('Show favorites'));
    await view.click(view.labelled('Add favorite Basil'));
    expect(view.api.add).toHaveBeenCalledWith('g1', { plantId: 'basil', seasonYear: undefined });
  });

  it('removes a planned crop and reloads', async () => {
    const view = await render();
    await view.click(view.labelled('Remove Tomato'));
    expect(view.api.remove).toHaveBeenCalledWith('g1', 'tomato', null);
    expect(view.api.get).toHaveBeenCalledTimes(2);
  });

  it('says so when an add fails', async () => {
    const view = await render({
      add: async () => {
        throw new Error('Calendar is full');
      },
    });
    view
      .picker()!
      .results.emit([plant({ id: 'kale', commonName: 'Kale', plantType: 'vegetable' })]);
    await settled(view.fixture);
    await view.click(view.labelled('Add Kale'));
    expect(view.el.querySelector('.error')?.textContent).toContain('Could not update calendar');
  });
});
