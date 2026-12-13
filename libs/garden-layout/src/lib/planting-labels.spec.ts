import { describe, expect, it } from 'vitest';
import { plantingMarkLabel } from './planting-labels';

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
