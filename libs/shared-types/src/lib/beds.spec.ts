import { describe, expect, it } from 'vitest';
import { areaCreateSchema, bedCreateSchema, soilTestCreateSchema, trayCreateSchema } from './beds';
import { companionPairDtoSchema, layoutPutSchema } from './layout';

const firstMessage = (result: { error?: { issues: { message: string }[] } }) =>
  result.error?.issues[0]?.message;

describe('bed and area request schemas', () => {
  it('says a bed needs a name when it has none', () => {
    expect(firstMessage(bedCreateSchema.safeParse({ lengthInches: 48, widthInches: 24 }))).toBe(
      'Bed name is required',
    );
  });

  it('asks for a kind of area a property can have', () => {
    const want = 'Choose a vegetable garden, fruit garden, or greenhouse';
    expect(firstMessage(areaCreateSchema.safeParse({ kind: 'orchard' }))).toBe(want);
    expect(firstMessage(areaCreateSchema.safeParse(null))).toBe(want);
  });

  it('says a tray needs a name, and how long one may be', () => {
    expect(firstMessage(trayCreateSchema.safeParse({ name: '  ' }))).toBe('Tray name is required');
    expect(firstMessage(trayCreateSchema.safeParse({}))).toBe('Tray name is required');
    expect(firstMessage(trayCreateSchema.safeParse({ name: 'x'.repeat(121) }))).toBe(
      'Tray name must be at most 120 characters',
    );
  });

  it('fills the results a soil test leaves out with null', () => {
    expect(soilTestCreateSchema.parse({ testedOn: '2026-04-01', ph: 6.5 })).toMatchObject({
      ph: 6.5,
      lab: null,
      nitrogen: null,
    });
  });

  it('calls a nameless walkway a walkway, not an area', () => {
    const walkway = {
      id: crypto.randomUUID(),
      name: ' ',
      originXInches: 0,
      originYInches: 0,
      lengthInches: 24,
      widthInches: 24,
    };
    expect(
      firstMessage(layoutPutSchema.safeParse({ beds: [], areas: [walkway], placements: [] })),
    ).toBe('Walkway name is required');
  });

  it("takes a dataset pair's id, which is not a uuid", () => {
    const plantId = crypto.randomUUID();
    const otherPlantId = crypto.randomUUID();
    const pair = {
      id: `catalog:${plantId}:${otherPlantId}`,
      plantId,
      otherPlantId,
      plantName: 'Tomato',
      otherName: 'Basil',
      kind: 'helps',
      reason: 'Basil is said to deter thrips.',
    };
    expect(companionPairDtoSchema.parse(pair)).toEqual(pair);
  });
});
