import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type {
  GardenPestDto,
  PestLookupItemDto,
  PestSightingCreateDto,
  PestSightingDto,
  PlantPestDto,
} from '@hedgerow/shared-types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { settled } from '@hedgerow/web-shared-ui/testing';
import { PestSightingForm } from './pest-sighting-form';
import { PestSightingsApiService } from '@hedgerow/web-care-data-access';

const NO_CONTROLS = { cultural: [], physical: [], biological: [], organic: [], conventional: [] };

const item = (over: Partial<PestLookupItemDto>): PestLookupItemDto => ({
  id: 'aphids',
  source: 'catalog',
  name: 'Aphids',
  aliases: [],
  crops: ['kale'],
  attacksBed: true,
  ...over,
});

const LOOKUP = [
  item({ id: 'flea-beetles', name: 'Flea beetles', aliases: ['Flea beetle'] }),
  item({}),
  item({ id: 'hornworm', name: 'Tomato hornworm', crops: ['tomato'], attacksBed: false }),
];

const GUIDANCE: PlantPestDto = {
  id: 'flea-beetles',
  name: 'Flea beetles',
  scientificName: null,
  kind: 'insect',
  signs: 'Small round holes in leaves',
  scoutStages: ['seedling'],
  controls: { ...NO_CONTROLS, physical: ['Cover seedlings with row cover'] },
  region: null,
  regionMatch: 'none',
};

function sightingFrom(body: PestSightingCreateDto, name: string): PestSightingDto {
  return {
    id: 's1',
    bedId: body.bedId,
    bedName: 'North',
    plantingId: body.plantingId ?? null,
    pest: { ...body.pest, name },
    seenOn: body.seenOn,
    severity: body.severity,
    note: body.note ?? null,
    recordedBy: 'Ann',
  };
}

async function render(pestId: string | null = null) {
  const record = vi.fn(async (_g: string, body: PestSightingCreateDto) =>
    sightingFrom(body, LOOKUP.find((i) => i.id === body.pest.id)?.name ?? 'Earwigs'),
  );
  const guidance = vi.fn(async () => GUIDANCE);
  const addPest = vi.fn(
    async (_g: string, pest: { name: string; crops: string[] }): Promise<GardenPestDto> => ({
      id: '00000000-0000-4000-8000-000000000001',
      sightings: 0,
      ...pest,
    }),
  );
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      {
        provide: PestSightingsApiService,
        useValue: { lookup: async () => LOOKUP, record, guidance, addPest },
      },
    ],
  });
  const fixture = TestBed.createComponent(PestSightingForm);
  fixture.componentRef.setInput('gardenId', 'g1');
  fixture.componentRef.setInput('bedId', 'b1');
  fixture.componentRef.setInput('plantings', [
    { id: 'p1', name: 'Kale', cropId: 'kale' },
    { id: 'p2', name: 'Kale, Lacinato', cropId: 'kale' },
    { id: 'p3', name: 'Mystery squash', cropId: null },
  ]);
  fixture.componentRef.setInput('pestId', pestId);
  const recorded: PestSightingDto[] = [];
  fixture.componentInstance.recorded.subscribe((s) => recorded.push(s));
  fixture.autoDetectChanges();
  await settled(fixture);
  const el: HTMLElement = fixture.nativeElement;
  const field = <T extends HTMLElement>(name: string) => el.querySelector<T>(`[name="${name}"]`)!;
  const button = (text: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
  const choose = async (name: string, text: string) => {
    const select = field<HTMLSelectElement>(name);
    select.selectedIndex = [...select.options].findIndex((o) => o.text.trim() === text);
    select.dispatchEvent(new Event('change'));
    await settled(fixture);
  };
  const type = async (name: string, value: string) => {
    const input = field<HTMLInputElement>(name);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await settled(fixture);
  };
  const click = async (text: string) => {
    button(text).click();
    await settled(fixture);
  };
  return { fixture, el, field, choose, type, click, record, guidance, addPest, recorded };
}

/** The radio button whose label reads `text`. */
const radio = (el: HTMLElement, text: string) =>
  [...el.querySelectorAll('label')]
    .find((l) => l.textContent?.trim() === text)!
    .querySelector<HTMLInputElement>('input[type="radio"]')!;

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.removeItem('og_conventional');
});

describe('PestSightingForm', () => {
  it("offers the bed's crops' pests in their own group, and a search narrows by name or other name", async () => {
    const { el, type } = await render();
    const groups = [...el.querySelectorAll('optgroup')].map((g) => g.label);
    expect(groups).toEqual(["On this bed's crops", 'Other pests']);
    await type('pestSearch', 'flea beetle');
    const options = [...el.querySelectorAll('optgroup option')].map((o) => o.textContent?.trim());
    expect(options).toEqual(['Flea beetles']);
    await type('pestSearch', 'earwig');
    expect(el.textContent).toContain('No pest matches');
  });

  it('records the chosen pest, then shows what to do about it', async () => {
    const { el, choose, type, click, record, guidance, recorded } = await render();
    await choose('pest', 'Flea beetles');
    radio(el, 'Spreading').click();
    await choose('planting', 'Kale');
    await type('seenOn', '2026-06-01');
    const note = el.querySelector<HTMLTextAreaElement>('[name="note"]')!;
    note.value = '  Holes in the lower leaves ';
    note.dispatchEvent(new Event('input'));
    await click('Save sighting');
    expect(record).toHaveBeenCalledWith('g1', {
      bedId: 'b1',
      plantingId: 'p1',
      pest: { source: 'catalog', id: 'flea-beetles' },
      seenOn: '2026-06-01',
      severity: 'spreading',
      note: 'Holes in the lower leaves',
    });
    expect(recorded).toHaveLength(1);
    expect(guidance).toHaveBeenCalledWith('g1', 'flea-beetles');
    expect(el.querySelector('[role="status"]')?.textContent).toContain('Recorded Flea beetles');
    expect(el.textContent).toContain('Cover seedlings with row cover');
  });

  it('remembers "Show conventional options" on the member’s account (#344)', async () => {
    const { el, choose, type, click, fixture } = await render();
    await choose('pest', 'Flea beetles');
    await type('seenOn', '2026-06-01');
    await click('Save sighting');
    const box = [...el.querySelectorAll('label')]
      .find((l) => l.textContent?.includes('Show conventional options'))!
      .querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(box.checked).toBe(false);
    box.click();
    const http = TestBed.inject(HttpTestingController);
    const put = http.expectOne('/api/account/conventional-options');
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({ show: true });
    put.flush(null);
    await settled(fixture);
    expect(box.checked).toBe(true);
    http.verify();
  });

  it("starts with a Scout task's pest chosen", async () => {
    const { field } = await render('hornworm');
    expect(field<HTMLSelectElement>('pest').selectedOptions[0]?.text.trim()).toBe(
      'Tomato hornworm',
    );
  });

  it('refuses to save without a pest or with a future day', async () => {
    const { el, choose, type, click, record } = await render();
    await click('Save sighting');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Choose a pest');
    await choose('pest', 'Aphids');
    await type('seenOn', '2999-01-01');
    await click('Save sighting');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('cannot be in the future');
    expect(record).not.toHaveBeenCalled();
  });

  it("adds a pest the list lacks to the property, with the bed's crops, and records it without advice", async () => {
    const { el, type, click, addPest, guidance, field } = await render();
    await type('pestSearch', 'Earwigs');
    await click('Not listed? Add it to this property');
    expect(field<HTMLInputElement>('ownPestName').value).toBe('Earwigs');
    // Kale once, though two plantings are kale; a plant outside the dataset has no crop to name.
    const crops = [...el.querySelectorAll('fieldset label')].map((l) => l.textContent?.trim());
    expect(crops).toEqual(['Kale']);
    await click('Add pest');
    expect(addPest).toHaveBeenCalledWith('g1', { name: 'Earwigs', crops: ['kale'] });
    expect(field<HTMLSelectElement>('pest').selectedOptions[0]?.text.trim()).toBe(
      "Earwigs (this property's)",
    );
    await click('Save sighting');
    expect(el.textContent).toContain('Recorded Earwigs');
    expect(guidance).not.toHaveBeenCalled();
  });

  it('says why a property pest cannot be added', async () => {
    const { el, click, addPest } = await render();
    addPest.mockRejectedValueOnce(new Error('offline'));
    await click('Not listed? Add it to this property');
    await click('Add pest');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Enter the pest');
    const name = el.querySelector<HTMLInputElement>('[name="ownPestName"]')!;
    name.value = 'Earwigs';
    name.dispatchEvent(new Event('input'));
    await click('Add pest');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('try when online');
  });
});
