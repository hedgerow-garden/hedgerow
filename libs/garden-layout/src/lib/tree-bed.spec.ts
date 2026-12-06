import { describe, expect, it } from 'vitest';
import { localToPlan } from './rotate';
import {
  rootstockChoice,
  rootstockOptions,
  rootstockSupportNote,
  sizeTreeBed,
  treeSpacingInches,
} from './tree-bed';

const m9 = {
  id: 'm9',
  name: 'M.9',
  sizeClass: 'dwarf' as const,
  sizePercent: { min: 30, max: 50 },
  spacingInches: null,
  support: 'always' as const,
  notes: 'Brittle roots.',
};
const g890 = {
  ...m9,
  id: 'g890',
  name: 'G.890',
  sizeClass: 'semiDwarf' as const,
  sizePercent: null,
  spacingInches: 200,
  support: 'young' as const,
};
const apple = {
  spacingInches: 165,
  rootstockSpacingInches: { dwarf: 94, semiDwarf: 165, standard: 295 },
  namedRootstocks: [m9, g890],
};
const choose = (name: string) => rootstockChoice(apple, name)!;

describe('tree beds sized by rootstock', () => {
  it('picks the rootstock spacing and falls back to the catalog spacing', () => {
    expect(treeSpacingInches(apple, choose('Dwarf'))).toBe(94);
    expect(treeSpacingInches(apple, choose('Standard'))).toBe(295);
    expect(treeSpacingInches({ spacingInches: 120 }, choose('Dwarf'))).toBe(120);
  });

  it('gives a named rootstock its own spacing, or else its size class’s', () => {
    expect(treeSpacingInches(apple, choose('M.9'))).toBe(94);
    expect(treeSpacingInches(apple, choose('G.890'))).toBe(200);
  });

  it('reads a recorded name as a named rootstock or a size class, whatever its case', () => {
    expect(choose('m.9')).toEqual({ sizeClass: 'dwarf', named: m9, name: 'M.9' });
    expect(choose(' semi-dwarf ')).toEqual({
      sizeClass: 'semiDwarf',
      named: null,
      name: 'Semi-dwarf',
    });
    expect(rootstockChoice(apple, 'my neighbour’s')).toBeNull();
    expect(rootstockChoice(apple, null)).toBeNull();
  });

  it('offers each size class, then its named rootstocks with their size', () => {
    expect(rootstockOptions(apple)).toEqual([
      {
        sizeClass: 'dwarf',
        label: 'Dwarf',
        options: [
          { value: 'Dwarf', label: 'Dwarf, name unknown' },
          { value: 'M.9', label: 'M.9 (30–50% of standard)' },
        ],
      },
      {
        sizeClass: 'semiDwarf',
        label: 'Semi-dwarf',
        options: [
          { value: 'Semi-dwarf', label: 'Semi-dwarf, name unknown' },
          { value: 'G.890', label: 'G.890' },
        ],
      },
      {
        sizeClass: 'standard',
        label: 'Standard',
        options: [{ value: 'Standard', label: 'Standard, name unknown' }],
      },
    ]);
  });

  it('says when a rootstock needs staking', () => {
    expect(rootstockSupportNote(choose('M.9'))).toBe('Stake or trellis it for life.');
    expect(rootstockSupportNote(choose('G.890'))).toBe('Stake it while it is young.');
    expect(rootstockSupportNote(choose('Dwarf'))).toBeNull();
  });

  it('resizes around the center in whole feet and keeps plantings in place', () => {
    const bed = {
      originXInches: 0,
      originYInches: 0,
      lengthInches: 96,
      widthInches: 96,
      orientation: 90 as const,
    };
    const sized = sizeTreeBed(bed, 165);
    expect(sized.spacingFeet).toBe(14);
    expect(sized.geometry).toMatchObject({
      lengthInches: 168,
      widthInches: 168,
      originXInches: -36,
      originYInches: -36,
    });
    // An herb at (20, 30) in the old bed is at the same plan point after.
    const before = localToPlan(bed, 20, 30);
    const after = localToPlan(sized.geometry, 20 + sized.shiftX, 30 + sized.shiftY);
    expect(after).toEqual(before);
  });
});
