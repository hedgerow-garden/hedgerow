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

  it('reads an empty filter as no filter, and answers a bad one with the list message', () => {
    const parsed = plantListQuerySchema.parse({ zone: '', plantType: '', sowNowFor: '' });
    expect(parsed).toMatchObject({ zone: undefined, plantType: undefined, sowNowFor: undefined });
    const bad = plantListQuerySchema.safeParse({ zone: '99' });
    expect(bad.error?.issues[0]?.message).toBe('Invalid list query');
  });
});
