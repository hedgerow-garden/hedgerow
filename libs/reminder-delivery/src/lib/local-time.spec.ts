import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { localTime } from './local-time';

describe('localTime', () => {
  it('gives the day and hour in the member’s zone, across the date line', () => {
    const at = new Date('2026-06-01T19:30:00Z');
    expect(localTime(at, 'UTC')).toEqual({ day: '2026-06-01', hour: 19 });
    expect(localTime(at, 'Pacific/Auckland')).toEqual({ day: '2026-06-02', hour: 7 });
    expect(localTime(at, 'America/Los_Angeles')).toEqual({ day: '2026-06-01', hour: 12 });
  });

  it('follows a clock change: London is UTC in winter and an hour ahead in summer', () => {
    expect(localTime(new Date('2026-01-15T07:00:00Z'), 'Europe/London').hour).toBe(7);
    expect(localTime(new Date('2026-07-15T07:00:00Z'), 'Europe/London').hour).toBe(8);
  });

  it('says midnight is hour 0, not 24', () => {
    expect(localTime(new Date('2026-06-01T00:00:00Z'), 'UTC')).toEqual({
      day: '2026-06-01',
      hour: 0,
    });
  });

  it('uses the server’s zone for no zone or one this runtime does not know', () => {
    const at = new Date('2026-06-01T12:00:00Z');
    const server = localTime(at, null);
    expect(localTime(at, 'Mars/Olympus_Mons')).toEqual(server);
  });

  it('always gives a real day and an hour from 0 to 23', () => {
    fc.assert(
      fc.property(
        fc.date({ min: new Date('2000-01-01'), max: new Date('2100-01-01'), noInvalidDate: true }),
        fc.constantFrom('UTC', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'Asia/Kathmandu'),
        (at, zone) => {
          const { day, hour } = localTime(at, zone);
          expect(day).toMatch(/^\d{4}-\d\d-\d\d$/);
          expect(Number.isNaN(Date.parse(day))).toBe(false);
          expect(hour).toBeGreaterThanOrEqual(0);
          expect(hour).toBeLessThan(24);
        },
      ),
    );
  });
});
