import { describe, expect, it } from 'vitest';
import { localIso } from './local-iso';

describe('localIso', () => {
  it('formats the local day', () => {
    expect(localIso(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});
