import { describe, expect, it } from 'vitest';
import {
  placementNotes,
  spacingInchesFor,
  sunDisagrees,
  type NotePlanting,
} from './placement-notes';

describe('placement notes', () => {
  it('says nothing about sun it cannot read', () => {
    expect(sunDisagrees('full sun', 'dappled')).toBe(false);
    expect(sunDisagrees('varies', 'shade')).toBe(false);
  });

  it('flags full sun against shade and still allows the placement', () => {
    expect(sunDisagrees('full sun', 'shade')).toBe(true);
    expect(sunDisagrees('part sun', 'shade')).toBe(false);
    expect(sunDisagrees('full', null)).toBe(false);
    const flags = placementNotes({
      beds: [{ id: 'bed', sun: 'shade' }],
      plantings: [
        {
          id: 'p1',
          plantId: 'tomato',
          commonName: 'Tomato',
          sunRequirements: 'full sun',
          spacingInches: 24,
          placement: { bedId: 'bed' },
        },
      ],
    });
    expect(flags).toEqual([
      expect.objectContaining({
        kind: 'sun',
        blocking: false,
        message: expect.stringContaining('Tomato'),
      }),
    ]);
  });

  it('goes by the bed’s area, not its station', () => {
    const grape = {
      id: 'p1',
      plantId: 'grape',
      commonName: 'Grape',
      plantType: 'vine',
      spacingInches: 96,
      placement: { bedId: 'bed' },
    };
    // A row moved into a fruit garden keeps no station; its area decides.
    const fits = placementNotes({
      beds: [{ id: 'bed', station: null, areaKind: 'fruit' }],
      plantings: [grape],
    });
    expect(fits.filter((f) => f.kind === 'area')).toEqual([]);
    const refused = placementNotes({
      beds: [{ id: 'bed', station: 'berry', areaKind: 'vegetable' }],
      plantings: [grape],
    });
    expect(refused.map((f) => f.kind)).toContain('area');
  });

  it('flags a planting its bed would no longer accept, without blocking', () => {
    const flags = placementNotes({
      beds: [{ id: 'veg', station: null }],
      plantings: [
        {
          id: 'p1',
          plantId: 'apple',
          commonName: 'Apple',
          plantType: 'tree',
          spacingInches: 165,
          placement: { bedId: 'veg' },
        },
      ],
    });
    expect(flags).toEqual([
      {
        kind: 'area',
        plantingIds: ['p1'],
        blocking: false,
        message: 'Apple no longer suits this bed',
      },
    ]);
  });

  it('notes another of the same family in the bed last year, as advice', () => {
    const kale = {
      id: 'p1',
      plantId: 'kale',
      commonName: 'Kale',
      family: 'Cabbage family',
      spacingInches: 18,
      placement: { bedId: 'bed' },
    };
    const broccoli = { bedId: 'bed', plantId: 'broccoli', commonName: 'Broccoli' };
    const notes = (family: string | null, bedId = 'bed') =>
      placementNotes({
        beds: [{ id: 'bed' }, { id: 'other' }],
        plantings: [kale],
        priorCrops: [{ ...broccoli, bedId, family }],
      });
    expect(notes('Cabbage family')).toEqual([
      {
        kind: 'repeat',
        plantingIds: ['p1'],
        blocking: false,
        message: 'Kale: Broccoli (cabbage family) grew in this bed last year',
      },
    ]);
    expect(notes('Onion family')).toEqual([]);
    expect(notes(null)).toEqual([]);
    expect(notes('Cabbage family', 'other')).toEqual([]);
  });

  it('notes a pest seen in the bed last season that attacks the crop, as advice', () => {
    const kale = {
      id: 'p1',
      plantId: 'kale',
      commonName: 'Kale',
      cropId: 'kale' as string | null,
      spacingInches: 18,
      placement: { bedId: 'bed' },
    };
    const notes = (bedId: string, crops: string[], planting = kale) =>
      placementNotes({
        beds: [{ id: 'bed' }, { id: 'other' }],
        plantings: [planting],
        pestHistory: [{ bedId, pestName: 'Flea beetles', crops, seenOn: '2025-06-20' }],
      });
    expect(notes('bed', ['kale', 'radish'])).toEqual([
      {
        kind: 'pest',
        plantingIds: ['p1'],
        blocking: false,
        message:
          'Kale: Flea beetles seen in this bed last June; protect it early, or grow something else here',
      },
    ]);
    expect(notes('other', ['kale'])).toEqual([]);
    expect(notes('bed', ['tomato'])).toEqual([]);
    // A plant outside the dataset has no crop for a pest to attack.
    expect(notes('bed', ['kale'], { ...kale, cropId: null })).toEqual([]);
  });

  it('notes a repeat and a companion without blocking save', () => {
    const flags = placementNotes({
      beds: [{ id: 'bed', sun: 'full' }],
      plantings: [
        {
          id: 'p1',
          plantId: 'tomato',
          commonName: 'Tomato',
          sunRequirements: 'full sun',
          spacingInches: 24,
          placement: { bedId: 'bed' },
        },
        {
          id: 'p2',
          plantId: 'basil',
          commonName: 'Basil',
          sunRequirements: 'full sun',
          spacingInches: 12,
          placement: { bedId: 'bed' },
        },
      ],
      priorCrops: [{ bedId: 'bed', plantId: 'tomato', commonName: 'Tomato' }],
      pairs: [
        {
          id: 'pair',
          plantId: 'basil',
          otherPlantId: 'tomato',
          plantName: 'Basil',
          otherName: 'Tomato',
          kind: 'helps',
          reason: 'scent',
        },
      ],
    });
    expect(flags.map((flag) => flag.kind).sort()).toEqual(['companion', 'repeat']);
    expect(flags.every((flag) => flag.blocking === false)).toBe(true);
    expect(flags.find((flag) => flag.kind === 'companion')?.message).toBe(
      'Basil helps Tomato — scent',
    );
  });

  it('notes a tree whose rootstock the property is too cold for, as advice (#395)', () => {
    const bud9 = {
      id: 'bud-9',
      name: 'Bud 9',
      sizeClass: 'dwarf' as const,
      sizePercent: null,
      spacingInches: null,
      support: null,
      notes: null,
      minZone: 4,
    };
    const tree: NotePlanting = {
      id: 'p1',
      plantId: 'apple',
      commonName: 'Apple',
      spacingInches: 94,
      rootstock: 'Bud 9',
      namedRootstocks: [bud9],
      zoneMin: 3,
      placement: { bedId: 'bed' },
    };
    const notes = (hardinessZone: number | null, planting = tree) =>
      placementNotes({ beds: [{ id: 'bed' }], plantings: [planting], hardinessZone });
    expect(notes(3)).toEqual([
      {
        kind: 'hardiness',
        plantingIds: ['p1'],
        blocking: false,
        message:
          'Apple on Bud 9 is hardy to zone 4; this property is zone 3, so it may not survive the winter.',
      },
    ]);
    expect(notes(4)).toEqual([]);
    expect(notes(null)).toEqual([]);
    // A tree not yet on the plan is not flagged.
    expect(notes(3, { ...tree, placement: null })).toEqual([]);
  });

  it('uses foot spacing for a tree and catalog inches otherwise', () => {
    expect(spacingInchesFor(10, 18)).toBe(120);
    expect(spacingInchesFor(null, 18)).toBe(18);
  });
});
