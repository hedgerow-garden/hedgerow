import { describe, expect, it } from 'vitest';
import { plantListQuerySchema } from './plant.schemas';

describe('plantListQuerySchema', () => {
  it('applies defaults for page and pageSize', () => {
    const parsed = plantListQuerySchema.parse({});
    expect(parsed.page).toBe(1);
    expect(parsed.pageSize).toBe(20);
  });

  it('coerces zone and rejects invalid plantType', () => {
    expect(plantListQuerySchema.parse({ zone: '7' }).zone).toBe(7);
    expect(() => plantListQuerySchema.parse({ plantType: 'alien' })).toThrow();
  });
});
