import { TestBed } from '@angular/core/testing';
import type { LayoutPlantingDto } from '@hedgerow/shared-types';
import { describe, expect, it } from 'vitest';
import { SeedToSow } from './seed-to-sow';
import { settled } from '@hedgerow/web-shared-ui/testing';

const carrot = (over: Partial<LayoutPlantingDto> = {}) =>
  ({
    id: crypto.randomUUID(),
    plantId: 'carrot',
    commonName: 'Carrot',
    cultivar: null,
    startMethod: 'direct_seed',
    plantedOn: null,
    seeding: { seedsPerGram: { min: 660, max: 880 }, minGerminationPercent: 55, viabilityYears: 3 },
    ...over,
  }) as LayoutPlantingDto;

async function render(plantings: LayoutPlantingDto[]) {
  const fixture = TestBed.createComponent(SeedToSow);
  fixture.componentRef.setInput('plantings', plantings);
  fixture.autoDetectChanges();
  await settled(fixture);
  return (fixture.nativeElement as HTMLElement).textContent.replace(/\s+/g, ' ');
}

describe('SeedToSow', () => {
  it('gives the seeds and grams each crop still needs, allowing for germination', async () => {
    const text = await render(Array.from({ length: 110 }, () => carrot()));
    expect(text).toContain('Seed to sow');
    expect(text).toContain('Carrot: 110 plants, about 200 seeds (0.3 g)');
    expect(text).toContain('Allows for the US minimum germination');
  });

  it('gives a count alone for a crop without seed facts', async () => {
    const text = await render([carrot({ commonName: 'Mystery', seeding: null })]);
    expect(text).toContain('Mystery: 1 plant, about 1 seed');
    expect(text).not.toContain(' g)');
    expect(text).not.toContain('Allows for');
  });

  it('shows nothing when every planting is sown or transplanted', async () => {
    const text = await render([
      carrot({ plantedOn: '2026-04-01' }),
      carrot({ startMethod: 'transplant' }),
    ]);
    expect(text.trim()).toBe('');
  });
});
