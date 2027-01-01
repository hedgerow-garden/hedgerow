import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import type {
  GardenRole,
  GardenVarietyCreateDto,
  GardenVarietyDto,
  GardenVarietyPatchDto,
  PlantSummaryDto,
} from '@hedgerow/shared-types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlantsApiService } from '@hedgerow/web-catalog-data-access';
import { GardensApiService } from '@hedgerow/web-gardens-data-access';
import { VarietiesApiService } from '@hedgerow/web-plantings-data-access';
import { NoticeService } from '@hedgerow/web-shared-ui';
import { settled } from '@hedgerow/web-shared-ui/testing';
import { GardenVarietiesPage } from './garden-varieties.page';

const variety = (over: Partial<GardenVarietyDto> = {}): GardenVarietyDto => ({
  id: crypto.randomUUID(),
  plantId: 'tomato',
  commonName: 'Tomato',
  cultivar: null,
  name: 'Cork',
  note: null,
  daysToMaturity: 70,
  ...over,
});

const tomato = { id: 'tomato', commonName: 'Tomato', cultivar: null } as PlantSummaryDto;

/** The page over a fake API that keeps its varieties, so a write shows on the reload. */
async function render(varieties: GardenVarietyDto[], role: GardenRole = 'owner') {
  const kept = [...varieties];
  const api = {
    list: vi.fn(async () => ({ myRole: role, varieties: kept })),
    add: vi.fn(async (_g: string, body: GardenVarietyCreateDto) => {
      const added = variety({ name: body.name, daysToMaturity: body.daysToMaturity ?? null });
      kept.push(added);
      return added;
    }),
    change: vi.fn(async (_g: string, id: string, body: GardenVarietyPatchDto) => {
      const i = kept.findIndex((v) => v.id === id);
      kept[i] = { ...kept[i]!, ...(body as Partial<GardenVarietyDto>) };
      return kept[i];
    }),
    remove: vi.fn(async (_g: string, _id: string) => {
      throw new HttpErrorResponse({
        status: 409,
        error: {
          error: { code: 'CONFLICT', message: 'Plantings or seed packets use this variety.' },
        },
      });
    }),
  };
  TestBed.configureTestingModule({
    providers: [
      { provide: VarietiesApiService, useValue: api },
      { provide: GardensApiService, useValue: { detail: async () => ({ name: 'Home' }) } },
      { provide: PlantsApiService, useValue: { list: async () => ({ items: [tomato] }) } },
      {
        provide: ActivatedRoute,
        useValue: { snapshot: { paramMap: convertToParamMap({ id: 'g1' }) } },
      },
    ],
  });
  const fixture = TestBed.createComponent(GardenVarietiesPage);
  fixture.autoDetectChanges();
  await settled(fixture);
  const el: HTMLElement = fixture.nativeElement;
  const text = () => (el.textContent ?? '').replace(/\s+/g, ' ');
  const button = (label: string) =>
    el.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  const type = (name: string, value: string) => {
    const input = el.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };
  return { fixture, el, text, button, type, api };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('GardenVarietiesPage', () => {
  it('lists each variety with its plant, days to harvest, and note', async () => {
    const view = await render([
      variety({ note: 'From Gran' }),
      variety({ name: 'Kerry', daysToMaturity: null }),
    ]);
    expect(view.text()).toContain('Tomato: Cork · 70 days to harvest');
    expect(view.text()).toContain('From Gran');
    expect(view.text()).toContain('Tomato: Kerry');
    expect(view.text()).not.toContain('Kerry ·');
  });

  it('adds a variety of a plant found in the catalog, a blank number sent as none', async () => {
    const view = await render([]);
    expect(view.text()).toContain('No varieties of your own yet');
    view.type('varietySearch', 'tomato');
    view.el
      .querySelector<HTMLFormElement>('section[aria-labelledby="add-variety"] form')!
      .dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect(view.button('Add a variety of Tomato')).not.toBeNull());
    view.type('tomato-name', " Gran's ");
    view.button('Add a variety of Tomato').click();
    await vi.waitFor(() => expect(view.api.add).toHaveBeenCalled());
    expect(view.api.add).toHaveBeenCalledWith('g1', {
      plantId: 'tomato',
      name: "Gran's",
      daysToMaturity: null,
      note: null,
    });
    await settled(view.fixture);
    expect(view.text()).toContain("Tomato: Gran's");
  });

  it('edits a variety’s days to harvest', async () => {
    const cork = variety();
    const view = await render([cork]);
    view.button('Edit Cork').click();
    await settled(view.fixture);
    view.type('edit-days', '65');
    view.el.querySelector<HTMLFormElement>('section form')!.dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect(view.api.change).toHaveBeenCalled());
    expect(view.api.change).toHaveBeenCalledWith('g1', cork.id, {
      name: 'Cork',
      daysToMaturity: 65,
      note: null,
    });
    await settled(view.fixture);
    expect(view.text()).toContain('Tomato: Cork · 65 days to harvest');
  });

  it('says why a variety in use cannot be deleted, after a confirm', async () => {
    const view = await render([variety()]);
    view.button('Delete Cork').click();
    await settled(view.fixture);
    expect(view.api.remove).not.toHaveBeenCalled();
    view.button('Confirm delete Cork').click();
    await vi.waitFor(() => expect(view.api.remove).toHaveBeenCalled());
    await settled(view.fixture);
    expect(TestBed.inject(NoticeService).current()?.message).toContain(
      'Plantings or seed packets use this variety.',
    );
    expect(view.text()).toContain('Tomato: Cork');
  });

  it('shows a viewer the varieties without ways to change them', async () => {
    const view = await render([variety()], 'viewer');
    expect(view.text()).toContain('Tomato: Cork');
    expect(view.el.querySelector('button[aria-label="Edit Cork"]')).toBeNull();
    expect(view.el.querySelector('section[aria-labelledby="add-variety"]')).toBeNull();
  });

  it('says a load cut off by the network was offline, not that the property is gone', async () => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: VarietiesApiService,
          useValue: {
            list: async () => {
              throw new HttpErrorResponse({ status: 0 });
            },
          },
        },
        { provide: GardensApiService, useValue: { detail: async () => null } },
        { provide: PlantsApiService, useValue: {} },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: convertToParamMap({ id: 'g1' }) } },
        },
      ],
    });
    const fixture = TestBed.createComponent(GardenVarietiesPage);
    fixture.autoDetectChanges();
    await settled(fixture);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'Could not load varieties while offline',
    );
  });
});
