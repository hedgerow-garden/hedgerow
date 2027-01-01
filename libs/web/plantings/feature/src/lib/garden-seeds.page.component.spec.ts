import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import type {
  GardenRole,
  PlantSummaryDto,
  SeedPacketCreateDto,
  SeedPacketDto,
  SeedPacketPatchDto,
} from '@hedgerow/shared-types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlantsApiService } from '@hedgerow/web-catalog-data-access';
import { GardensApiService } from '@hedgerow/web-gardens-data-access';
import { SeedPacketsApiService, VarietiesApiService } from '@hedgerow/web-plantings-data-access';
import { settled } from '@hedgerow/web-shared-ui/testing';
import { GardenSeedsPage } from './garden-seeds.page';

const packet = (over: Partial<SeedPacketDto> = {}): SeedPacketDto => ({
  id: crypto.randomUUID(),
  plantId: 'carrot',
  varietyId: null,
  commonName: 'Carrot',
  cultivar: null,
  packedForYear: 2026,
  grams: 2.5,
  seeds: 1500,
  note: null,
  viability: { status: 'good', goodThrough: 2028 },
  sowThisWeek: true,
  ...over,
});

const okra = { id: 'okra', commonName: 'Okra', cultivar: null } as PlantSummaryDto;

/** The property's own variety of carrot (#308). */
const varieties = {
  list: async () => ({
    myRole: 'owner' as const,
    varieties: [
      {
        id: 'gran',
        plantId: 'carrot',
        commonName: 'Carrot',
        cultivar: null,
        name: "Gran's",
        note: null,
        daysToMaturity: null,
      },
    ],
  }),
};

/** The page over a fake API that keeps its packets, so a write shows on the reload. */
async function render(packets: SeedPacketDto[], role: GardenRole = 'owner') {
  const kept = [...packets];
  const api = {
    list: vi.fn(async () => ({ myRole: role, packets: kept })),
    add: vi.fn(async (_g: string, body: SeedPacketCreateDto) => {
      const added = packet({
        plantId: body.plantId,
        commonName: 'Okra',
        seeds: body.seeds ?? null,
      });
      kept.push(added);
      return added;
    }),
    change: vi.fn(async (_g: string, id: string, body: SeedPacketPatchDto) => {
      const i = kept.findIndex((p) => p.id === id);
      kept[i] = { ...kept[i]!, ...(body as Partial<SeedPacketDto>) };
      return kept[i];
    }),
    remove: vi.fn(async (_g: string, id: string) => {
      kept.splice(
        kept.findIndex((p) => p.id === id),
        1,
      );
    }),
  };
  TestBed.configureTestingModule({
    providers: [
      { provide: SeedPacketsApiService, useValue: api },
      { provide: VarietiesApiService, useValue: varieties },
      { provide: GardensApiService, useValue: { detail: async () => ({ name: 'Home' }) } },
      { provide: PlantsApiService, useValue: { list: async () => ({ items: [okra] }) } },
      {
        provide: ActivatedRoute,
        useValue: { snapshot: { paramMap: convertToParamMap({ id: 'g1' }) } },
      },
    ],
  });
  const fixture = TestBed.createComponent(GardenSeedsPage);
  fixture.autoDetectChanges();
  await settled(fixture);
  const el: HTMLElement = fixture.nativeElement;
  const text = (selector?: string) =>
    ((selector ? el.querySelector(selector) : el)?.textContent ?? '').replace(/\s+/g, ' ');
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

describe('GardenSeedsPage', () => {
  it('lists packets with their year, amount, and viability, and those to sow this week', async () => {
    const view = await render([
      packet(),
      packet({
        commonName: 'Onion',
        packedForYear: 2024,
        grams: null,
        seeds: null,
        note: 'Half used',
        viability: { status: 'old', goodThrough: 2024 },
        sowThisWeek: false,
      }),
    ]);
    expect(view.text('section[aria-labelledby="sow-this-week"]')).toContain(
      'Carrot · packed for 2026 · 2.5 g · 1,500 seeds · Good through 2028',
    );
    expect(view.text('section[aria-labelledby="sow-this-week"]')).not.toContain('Onion');
    const all = view.text('section[aria-labelledby="seed-packets"]');
    expect(all).toContain(
      'Onion · packed for 2024 · Past its best since 2025: sow a few to test it first',
    );
    expect(all).toContain('Half used');
  });

  it('says what the page is for when there are no packets, and has no sow-this-week list', async () => {
    const view = await render([]);
    expect(view.text()).toContain('No seed packets yet');
    expect(view.el.querySelector('section[aria-labelledby="sow-this-week"]')).toBeNull();
  });

  it('adds a packet from a catalog search, blanks sent as none', async () => {
    const view = await render([]);
    view.type('seedSearch', 'okra');
    view.el
      .querySelector<HTMLFormElement>('section[aria-labelledby="add-packet"] form')!
      .dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect(view.button('Add Okra packet')).not.toBeNull());
    view.type('okra-seeds', '40');
    view.button('Add Okra packet').click();
    await vi.waitFor(() => expect(view.api.add).toHaveBeenCalled());
    expect(view.api.add).toHaveBeenCalledWith('g1', {
      plantId: 'okra',
      varietyId: null,
      packedForYear: null,
      grams: null,
      seeds: 40,
      note: null,
    });
    await settled(view.fixture);
    expect(view.text('section[aria-labelledby="seed-packets"]')).toContain('Okra');
  });

  it('edits a packet’s amount and clears a field left blank', async () => {
    const carrot = packet();
    const view = await render([carrot]);
    view.button('Edit Carrot packet').click();
    await settled(view.fixture);
    view.type('edit-grams', '');
    view.type('edit-seeds', '900');
    view.el
      .querySelector<HTMLFormElement>('section[aria-labelledby="seed-packets"] form')!
      .dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect(view.api.change).toHaveBeenCalled());
    expect(view.api.change).toHaveBeenCalledWith('g1', carrot.id, {
      varietyId: null,
      packedForYear: 2026,
      grams: null,
      seeds: 900,
      note: null,
    });
    await settled(view.fixture);
    expect(view.text()).toContain('Carrot · packed for 2026 · 900 seeds');
  });

  it("offers a carrot packet the property's own carrot varieties, and no other plant's", async () => {
    const carrot = packet();
    const view = await render([carrot, packet({ plantId: 'onion', commonName: 'Onion' })]);
    view.button('Edit Onion packet').click();
    await settled(view.fixture);
    expect(view.el.querySelector('select[name="edit-variety"]')).toBeNull();
    // Editing another packet closes the onion's form.
    view.button('Edit Carrot packet').click();
    await settled(view.fixture);
    const select = view.el.querySelector<HTMLSelectElement>('select[name="edit-variety"]')!;
    expect([...select.options].map((o) => o.text.trim())).toEqual([
      'As the catalog has it',
      "Gran's",
    ]);
    select.value = 'gran';
    select.dispatchEvent(new Event('change'));
    view.el
      .querySelector<HTMLFormElement>('section[aria-labelledby="seed-packets"] form')!
      .dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect(view.api.change).toHaveBeenCalled());
    expect(view.api.change.mock.calls[0]![2]).toMatchObject({ varietyId: 'gran' });
  });

  it('deletes a packet only after a confirm', async () => {
    const view = await render([packet()]);
    view.button('Delete Carrot packet').click();
    await settled(view.fixture);
    expect(view.api.remove).not.toHaveBeenCalled();
    view.button('Confirm delete Carrot packet').click();
    await vi.waitFor(() => expect(view.api.remove).toHaveBeenCalled());
    await settled(view.fixture);
    expect(view.text()).toContain('No seed packets yet');
  });

  it('shows a viewer the packets without ways to change them', async () => {
    const view = await render([packet()], 'viewer');
    expect(view.text()).toContain('Carrot');
    expect(view.el.querySelector('button[aria-label="Edit Carrot packet"]')).toBeNull();
    expect(view.el.querySelector('section[aria-labelledby="add-packet"]')).toBeNull();
  });

  it('says a load cut off by the network was offline, not that the property is gone', async () => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SeedPacketsApiService,
          useValue: {
            list: async () => {
              throw new HttpErrorResponse({ status: 0 });
            },
          },
        },
        { provide: VarietiesApiService, useValue: varieties },
        { provide: GardensApiService, useValue: { detail: async () => null } },
        { provide: PlantsApiService, useValue: {} },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: convertToParamMap({ id: 'g1' }) } },
        },
      ],
    });
    const fixture = TestBed.createComponent(GardenSeedsPage);
    fixture.autoDetectChanges();
    await settled(fixture);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'Could not load seed packets while offline',
    );
  });
});
