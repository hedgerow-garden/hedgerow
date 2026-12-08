import { describe, expect, it } from 'vitest';
import { layoutPlantingLabels, plantingMarkLabel } from './planting-labels';

describe('layoutPlantingLabels', () => {
  it('puts each name below its mark', () => {
    const labels = layoutPlantingLabels([{ id: 'a', name: 'Basil', x: 20, y: 20, r: 6 }]);
    expect(labels[0]?.x).toBe(20);
    expect(labels[0]?.y).toBeGreaterThan(26);
  });

  it('nudge stacked labels when marks sit on top of each other', () => {
    const labels = layoutPlantingLabels([
      { id: 'a', name: 'Sweet Basil', x: 40, y: 24, r: 6 },
      { id: 'b', name: 'Cherry Tomato', x: 42, y: 24, r: 12 },
    ]);
    expect(Math.abs((labels[0]?.y ?? 0) - (labels[1]?.y ?? 0))).toBeGreaterThanOrEqual(6);
  });
});

describe('plantingMarkLabel', () => {
  it('keeps the whole name, however small the mark (#296)', () => {
    expect(plantingMarkLabel('Tomato', 9).text).toBe('Tomato');
    expect(plantingMarkLabel('Sweet pepper', 6).text).toBe('Sweet pepper');
    expect(plantingMarkLabel('Basil', 0).text).toBe('Basil');
  });

  it('uses the usual size for a short name in a large mark', () => {
    expect(plantingMarkLabel('Basil', 20).fontSize).toBe(4.6);
  });

  it('shrinks a name that would overflow its mark so it fits across it', () => {
    const { fontSize } = plantingMarkLabel('Sweet pepper', 6);
    expect(fontSize).toBeLessThan(4.6);
    const width = 'Sweet pepper'.length * fontSize * (3.1 / 4.6);
    expect(width).toBeLessThanOrEqual(2 * 6);
  });

  it('gives a longer name a smaller font in the same mark', () => {
    expect(plantingMarkLabel('Brussels sprouts', 6).fontSize).toBeLessThan(
      plantingMarkLabel('Kale', 6).fontSize,
    );
  });

  it('gives an empty name the usual size', () => {
    expect(plantingMarkLabel('', 6)).toEqual({ text: '', fontSize: 4.6 });
  });
});
