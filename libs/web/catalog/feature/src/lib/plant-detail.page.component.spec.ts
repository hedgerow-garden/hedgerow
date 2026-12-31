import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import type { CatalogCompanionDto, PlantDetailDto, PlantPestDto } from '@hedgerow/shared-types';
import { AuthApiService } from '@hedgerow/web-shared-data-access';
import {
  FavoritesApiService,
  PlantsApiService,
  withCompanionDefaults,
} from '@hedgerow/web-catalog-data-access';
import { PlantDetailPage } from './plant-detail.page';
import { signal } from '@angular/core';
import { of } from 'rxjs';
import { settled } from '@hedgerow/web-shared-ui/testing';

const companion = (over: Partial<CatalogCompanionDto>): CatalogCompanionDto => ({
  cropId: 'basil',
  name: 'Basil',
  kind: 'helps',
  benefits: ['deters-pests'],
  evidence: 'research',
  reason: 'Fewer thrips.',
  reference: 'A study',
  shownIn: [{ where: 'Iowa, USA', zones: { min: 5, max: 5 } }],
  ...over,
});

const tomato = (over: Partial<PlantDetailDto> = {}): PlantDetailDto => ({
  id: 't1',
  commonName: 'Tomato',
  species: 'Solanum lycopersicum',
  cultivar: null,
  plantType: 'vegetable',
  zoneMin: 1,
  zoneMax: 13,
  sunRequirements: 'Full sun',
  waterNeeds: 'Moderate',
  daysToMaturity: 55,
  spacingInches: 20,
  waterIntervalDays: 7,
  fertilizeIntervalDays: 14,
  status: 'active',
  retiredReason: null,
  replacement: null,
  isFavorite: false,
  illustrationUrl: null,
  growingGuidance: { indoorStart: null, outdoorSow: null, transplant: null, fallSow: null },
  sowingTemperature: null,
  soilPh: { min: 6, max: 7 },
  seeding: null,
  cropCoefficients: null,
  rootstockCropCoefficients: null,
  rootstockGrowth: null,
  companions: [],
  companionZones: [],
  varieties: [],
  pests: [],
  ...over,
});

const none = { cultural: [], physical: [], biological: [], organic: [], conventional: [] };
const hornworm = (over: Partial<PlantPestDto> = {}): PlantPestDto => ({
  id: 'tomato-hornworm',
  name: 'Tomato hornworm',
  scientificName: 'Manduca quinquemaculata',
  kind: 'insect',
  signs: 'Large green caterpillars strip leaves.',
  scoutStages: ['vegetative', 'fruiting'],
  controls: { ...none, physical: ['Hand-pick them.'] },
  region: {
    where: 'Minnesota, USA',
    country: 'US',
    zones: { min: 3, max: 5 },
    when: 'Midsummer.',
    threshold: 'One per plant.',
    controls: { ...none, organic: ['Bt.'], conventional: ['Carbaryl.'] },
    reference: 'UMN Extension',
  },
  regionMatch: 'country',
  ...over,
});

/** The member's remembered choice, and every save of it. */
let auth: {
  units: unknown;
  showConventional: ReturnType<typeof signal<boolean>>;
  saved: boolean[];
};

async function render(plant: PlantDetailDto | null, showConventional = false) {
  const remembered = signal(showConventional);
  auth = {
    units: signal('imperial'),
    showConventional: remembered,
    saved: [],
  };
  const stub = {
    ...auth,
    setShowConventional: async (show: boolean) => {
      auth.saved.push(show);
      remembered.set(show);
    },
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      {
        provide: ActivatedRoute,
        useValue: { paramMap: of(convertToParamMap({ id: 't1' })) },
      },
      { provide: PlantsApiService, useValue: { detail: async () => plant } },
      { provide: FavoritesApiService, useValue: {} },
      { provide: AuthApiService, useValue: stub },
    ],
  });
  const fixture = TestBed.createComponent(PlantDetailPage);
  fixture.autoDetectChanges();
  await settled(fixture);
  return fixture.nativeElement as HTMLElement;
}

describe('PlantDetailPage', () => {
  it('shows the plant’s facts', async () => {
    const el = await render(tomato());
    expect(el.querySelector('h2')!.textContent.trim()).toBe('Tomato');
    expect(el.textContent).toContain('6.0–7.0');
    expect(el.querySelector('section.companions')).toBeNull();
    expect(el.textContent).not.toContain('Seeds per gram');
  });

  it('shows seeds per gram, the germination minimum, and how long seed keeps', async () => {
    const el = await render(
      tomato({
        seeding: {
          seedsPerGram: { min: 350, max: 400 },
          minGerminationPercent: 75,
          viabilityYears: 1,
        },
      }),
    );
    const fact = (term: string) =>
      [...el.querySelectorAll('dl.plant-facts dt')]
        .find((dt) => dt.textContent.trim() === term)
        ?.nextElementSibling?.textContent.replace(/\s+/g, ' ')
        .trim();
    expect(fact('Seeds per gram')).toBe('350–400');
    expect(fact('Germination')).toBe('At least 75% (the US legal minimum for seed sold)');
    expect(fact('Seed keeps')).toBe('1 year stored cool and dry');
  });

  it('says a retired plant is no longer offered, why, and what to grow instead', async () => {
    const el = await render(
      tomato({
        status: 'deprecated',
        retiredReason: 'No source shows it is still sold.',
        replacement: { id: 't2', commonName: 'Tomato', cultivar: 'Cherry' },
      }),
    );
    const banner = el.querySelector('.banner')!;
    expect(banner.textContent.replace(/\s+/g, ' ')).toContain(
      'No longer offered. No source shows it is still sold. Grow Tomato (Cherry) instead',
    );
    expect(banner.querySelector('a')!.getAttribute('href')).toBe('/plants/t2');
  });

  it('says a plant that left the catalog is no longer offered, with nothing to grow instead', async () => {
    const el = await render(tomato({ status: 'deprecated' }));
    expect(el.querySelector('.banner')!.textContent).toContain('It has left the plant catalog.');
    expect(el.querySelector('.banner a')).toBeNull();
  });

  it('shows the soil temperature to sow at without a growing range', async () => {
    const el = await render(
      tomato({ sowingTemperature: { minC: null, maxC: null, minSoilC: 10 } }),
    );
    const terms = [...el.querySelectorAll('dt')].map((dt) => dt.textContent.trim());
    expect(terms).toContain('Soil to sow');
    expect(terms).not.toContain('Grows in');
  });

  it('shows a tree’s spacing and crop coefficients on each rootstock', async () => {
    const el = await render(
      tomato({
        commonName: 'Peach',
        plantType: 'tree',
        rootstockSpacingInches: { dwarf: 118, semiDwarf: 177, standard: null },
        rootstockCropCoefficients: { dwarf: { initial: 0.45, mid: 1.05, end: 0.7 } },
        rootstockGrowth: {
          semiDwarf: { heightM: { min: 3, max: 4.5 }, yearsToFruit: { min: 3, max: 4 } },
        },
      }),
    );
    const facts = [...el.querySelectorAll('dt')].map(
      (dt) => `${dt.textContent.trim()}: ${dt.nextElementSibling?.textContent.trim()}`,
    );
    expect(facts).toContainEqual(
      expect.stringMatching(
        /^Dwarf rootstock: .+ apart; crop coefficient 0\.45 young, 1\.05 at full growth, 0\.70 at harvest$/,
      ),
    );
    expect(facts).toContainEqual(
      expect.stringMatching(
        /^Semi-dwarf rootstock: [^;]+ apart; 10–15 ft tall; first fruit in 3–4 years$/,
      ),
    );
    expect(facts.some((f) => f.startsWith('Standard rootstock'))).toBe(false);
  });

  it('says so when the plant cannot be loaded', async () => {
    const el = await render(null);
    expect(el.textContent).toContain('Plant unavailable offline or not found.');
  });

  it('groups companions, with evidence, benefits, and where each was shown', async () => {
    const el = await render(
      tomato({
        companions: [
          companion({}),
          companion({
            cropId: 'potato',
            name: 'Potato',
            kind: 'hinders',
            benefits: ['shares-pests'],
            evidence: 'extension',
            reason: 'Both get late blight.',
            reference: null,
            shownIn: [
              { where: 'Minnesota, USA', zones: { min: 3, max: 5 } },
              { where: 'Greenhouse', zones: null },
            ],
          }),
        ],
        companionZones: [5],
      }),
    );
    const section = el.querySelector('section.companions')!;
    expect([...section.querySelectorAll('h3')].map((h) => h.textContent)).toEqual([
      'Grows well with',
      'Keep apart from',
    ]);
    const [basil, potato] = [...section.querySelectorAll('li')].map((li) =>
      li.textContent.replace(/\s+/g, ' ').trim(),
    );
    expect(basil).toContain('Basil Research · deters pests');
    expect(basil).toContain('Shown in Iowa, USA (zone 5). Source: A study.');
    expect(potato).toContain('Potato Extension guidance · shares pests');
    expect(potato).toContain('Shown in Minnesota, USA (zones 3–5); Greenhouse.');
    expect(potato).not.toContain('Source:');
    expect(section.textContent).toContain('Pairs shown near zone 5 (your properties) come first.');
  });

  it('still renders a plant cached before companions existed', async () => {
    const old = tomato();
    delete (old as Partial<PlantDetailDto>).companions;
    delete (old as Partial<PlantDetailDto>).companionZones;
    // The offline cache fills in what older details lack (cached-detail.ts).
    const el = await render(withCompanionDefaults(old));
    expect(el.querySelector('h2')!.textContent.trim()).toBe('Tomato');
    expect(el.querySelector('.companions')).toBeNull();
  });

  it('links to the crop’s other varieties, with what tells them apart', async () => {
    const el = await render(
      tomato({
        varieties: [
          {
            id: 'r',
            commonName: 'Tomato',
            cultivar: 'Roma',
            daysToMaturity: 75,
            spacingInches: 24,
          },
          {
            id: 'b',
            commonName: 'Tomato',
            cultivar: null,
            daysToMaturity: null,
            spacingInches: null,
          },
        ],
      }),
    );
    const items = [...el.querySelectorAll('section.varieties li')].map((li) =>
      li.textContent.replace(/\s+/g, ' ').trim(),
    );
    expect(items).toEqual(['Tomato (Roma)75 days · 24 in apart', 'Tomato']);
    expect(el.querySelector('section.varieties a')!.getAttribute('href')).toBe('/plants/r');
  });

  it('shows pests with organic products first and conventional ones only on request', async () => {
    const el = await render(
      tomato({
        pests: [
          hornworm(),
          hornworm({
            id: 'early-blight',
            name: 'Early blight',
            kind: 'disease',
            scientificName: null,
            region: {
              ...hornworm().region!,
              where: 'California, USA',
              zones: { min: 9, max: 9 },
              threshold: null,
              controls: none,
            },
            regionMatch: 'nearest',
          }),
          hornworm({ id: 'aphids', name: 'Aphids', region: null, regionMatch: 'none' }),
        ],
      }),
    );
    const section = el.querySelector('section.pests')!;
    const text = () =>
      [...section.querySelectorAll('.pest-list > li')].map((li) =>
        li.textContent.replace(/\s+/g, ' ').trim(),
      );
    const [worm, blight, aphids] = text();
    expect(worm).toContain('Tomato hornworm Insect');
    expect(worm).toContain('Look for it on growing plants, fruiting.');
    expect(worm).toContain('By hand or barrierHand-pick them.');
    expect(worm).toContain('Guidance for Minnesota, USA (zones 3–5).');
    expect(worm).toContain('When: Midsummer.Act when: One per plant.');
    expect(worm).toContain('Organic productsBt.');
    expect(worm).not.toContain('Carbaryl');
    expect(blight).toContain('Guidance from California, USA (zone 9), the nearest we have');
    expect(blight).toContain('This guidance names no organic product');
    expect(aphids).toContain('We have no timing or products for your country yet');
    expect(section.textContent).toContain('choose products labelled for organic use');

    section.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    // The page redraws itself on the signal change (no zone.js).
    await new Promise((resolve) => setTimeout(resolve));
    expect(text()[0]).toContain('Conventional productsCarbaryl.');
    expect(auth.saved).toEqual([true]);
    expect(text()[1]).toContain('This guidance names no conventional product.');
  });

  it('shows conventional products at once for a member who chose them before (#344)', async () => {
    const el = await render(tomato({ pests: [hornworm()] }), true);
    const box = el.querySelector<HTMLInputElement>('section.pests input[type=checkbox]')!;
    expect(box.checked).toBe(true);
    expect(el.querySelector('section.pests')!.textContent).toContain('Carbaryl.');
    expect(auth.saved).toEqual([]);
  });
});
