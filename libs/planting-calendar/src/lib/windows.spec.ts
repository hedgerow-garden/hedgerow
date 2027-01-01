import { describe, expect, it } from 'vitest';
import { computeWindows, seasonYear, sowingPlan, windowsAvailable } from './windows';
import type { GrowingGuidanceDto } from '@hedgerow/shared-types';

const tomatoGuidance: GrowingGuidanceDto = {
  indoorStart: { frostAnchor: 'last', weeksEarliest: -8, weeksLatest: -6 },
  outdoorSow: null,
  transplant: { frostAnchor: 'last', weeksEarliest: 1, weeksLatest: 2 },
  fallSow: null,
};

const spinachGuidance: GrowingGuidanceDto = {
  indoorStart: null,
  outdoorSow: { frostAnchor: 'first', weeksEarliest: -8, weeksLatest: -6 },
  transplant: null,
  fallSow: null,
};

const typicalFrost = {
  lastFrost: { month: 4, day: 15 },
  firstFrost: { month: 10, day: 20 },
};

describe('computeWindows', () => {
  it('shifts last-frost indoor/transplant as a range (Apr 15 tomato)', () => {
    const windows = computeWindows({
      frost: typicalFrost,
      guidance: tomatoGuidance,
      daysToMaturity: 65,
      year: 2024,
    });
    expect(windows.indoorStart).toEqual({
      earliest: { month: 2, day: 19 },
      latest: { month: 3, day: 4 },
      wrapsYear: false,
    });
    expect(windows.transplant).toEqual({
      earliest: { month: 4, day: 22 },
      latest: { month: 4, day: 29 },
      wrapsYear: false,
    });
    expect(windows.outdoorSow).toBeNull();
    expect(windows.harvest).toEqual({
      earliest: { month: 6, day: 26 },
      latest: { month: 7, day: 3 },
      wrapsYear: false,
    });
  });

  it('counts a fall sowing back from the first frost', () => {
    const lettuce: GrowingGuidanceDto = {
      ...spinachGuidance,
      fallSow: { frostAnchor: 'first', weeksEarliest: -8, weeksLatest: -4 },
    };
    expect(
      computeWindows({ frost: typicalFrost, guidance: lettuce, daysToMaturity: 45, year: 2024 })
        .fallSow,
    ).toEqual({
      earliest: { month: 8, day: 25 },
      latest: { month: 9, day: 22 },
      wrapsYear: false,
    });
  });

  it('SC-003: same guidance with different last frost yields different indoor ranges', () => {
    const a = computeWindows({
      frost: { lastFrost: { month: 4, day: 1 }, firstFrost: { month: 10, day: 20 } },
      guidance: tomatoGuidance,
      daysToMaturity: 65,
      year: 2024,
    });
    const b = computeWindows({
      frost: { lastFrost: { month: 5, day: 1 }, firstFrost: { month: 10, day: 20 } },
      guidance: tomatoGuidance,
      daysToMaturity: 65,
      year: 2024,
    });
    expect(a.indoorStart?.earliest).not.toEqual(b.indoorStart?.earliest);
    expect(a.transplant?.earliest).not.toEqual(b.transplant?.earliest);
    expect(a.outdoorSow).toBeNull();
    expect(b.outdoorSow).toBeNull();
  });

  it('isolates last vs first frost: spinach sow ignores last frost', () => {
    const a = computeWindows({
      frost: typicalFrost,
      guidance: spinachGuidance,
      daysToMaturity: 45,
      year: 2024,
    });
    const shiftedLast = computeWindows({
      frost: { lastFrost: { month: 5, day: 1 }, firstFrost: { month: 10, day: 20 } },
      guidance: spinachGuidance,
      daysToMaturity: 45,
      year: 2024,
    });
    const shiftedFirst = computeWindows({
      frost: { lastFrost: { month: 4, day: 15 }, firstFrost: { month: 11, day: 1 } },
      guidance: spinachGuidance,
      daysToMaturity: 45,
      year: 2024,
    });
    expect(a.outdoorSow).toEqual(shiftedLast.outdoorSow);
    expect(a.outdoorSow).not.toEqual(shiftedFirst.outdoorSow);
    expect(a.outdoorSow).toEqual({
      earliest: { month: 8, day: 25 },
      latest: { month: 9, day: 8 },
      wrapsYear: false,
    });
  });

  it('stores a single catalog number as a same-day range', () => {
    const windows = computeWindows({
      frost: typicalFrost,
      guidance: {
        indoorStart: { frostAnchor: 'last', weeksEarliest: -4, weeksLatest: -4 },
        outdoorSow: null,
        transplant: null,
        fallSow: null,
      },
      daysToMaturity: null,
      year: 2024,
    });
    expect(windows.indoorStart?.earliest).toEqual(windows.indoorStart?.latest);
    expect(windows.harvest).toBeNull();
  });

  it('harvest prefers transplant, then sow, then indoor', () => {
    const fromTransplant = computeWindows({
      frost: typicalFrost,
      guidance: tomatoGuidance,
      daysToMaturity: 10,
      year: 2024,
    });
    expect(fromTransplant.harvest?.earliest).toEqual({ month: 5, day: 2 });

    const fromSow = computeWindows({
      frost: typicalFrost,
      guidance: {
        indoorStart: { frostAnchor: 'last', weeksEarliest: -8, weeksLatest: -6 },
        outdoorSow: { frostAnchor: 'last', weeksEarliest: 0, weeksLatest: 1 },
        transplant: null,
        fallSow: null,
      },
      daysToMaturity: 10,
      year: 2024,
    });
    expect(fromSow.harvest?.earliest).toEqual({ month: 4, day: 25 });

    const fromIndoor = computeWindows({
      frost: typicalFrost,
      guidance: {
        indoorStart: { frostAnchor: 'last', weeksEarliest: -8, weeksLatest: -6 },
        outdoorSow: null,
        transplant: null,
        fallSow: null,
      },
      daysToMaturity: 10,
      year: 2024,
    });
    expect(fromIndoor.harvest?.earliest).toEqual({ month: 2, day: 29 });
  });

  it('missing guidance or incomplete frost yields unavailable windows', () => {
    const noGuidance = computeWindows({
      frost: typicalFrost,
      guidance: {
        indoorStart: null,
        outdoorSow: null,
        transplant: null,
        fallSow: null,
      },
      daysToMaturity: 65,
      year: 2024,
    });
    expect(noGuidance).toEqual({
      indoorStart: null,
      outdoorSow: null,
      transplant: null,
      fallSow: null,
      harvest: null,
    });

    const incomplete = computeWindows({
      frost: { lastFrost: { month: 4, day: 15 }, firstFrost: null },
      guidance: tomatoGuidance,
      daysToMaturity: 65,
      year: 2024,
    });
    expect(incomplete.indoorStart).toBeNull();
    expect(incomplete.harvest).toBeNull();
  });

  it('does not clip ranges to frost dates', () => {
    const windows = computeWindows({
      frost: typicalFrost,
      guidance: tomatoGuidance,
      daysToMaturity: 65,
      year: 2024,
    });
    expect(windows.indoorStart?.latest).toEqual({ month: 3, day: 4 });
    expect(windows.transplant?.earliest).toEqual({ month: 4, day: 22 });
  });

  it('keeps a 29 February frost day in a leap year', () => {
    const windows = computeWindows({
      frost: { lastFrost: { month: 2, day: 29 }, firstFrost: { month: 10, day: 1 } },
      guidance: {
        indoorStart: { frostAnchor: 'last', weeksEarliest: 0, weeksLatest: 0 },
        outdoorSow: null,
        transplant: null,
        fallSow: null,
      },
      daysToMaturity: null,
      year: 2024,
    });
    expect(windows.indoorStart).toEqual({
      earliest: { month: 2, day: 29 },
      latest: { month: 2, day: 29 },
      wrapsYear: false,
    });
  });

  it('marks wrapsYear when a range crosses 31 Dec', () => {
    const windows = computeWindows({
      frost: { lastFrost: { month: 1, day: 5 }, firstFrost: { month: 10, day: 20 } },
      guidance: {
        indoorStart: { frostAnchor: 'last', weeksEarliest: -4, weeksLatest: 1 },
        outdoorSow: null,
        transplant: null,
        fallSow: null,
      },
      daysToMaturity: null,
      year: 2024,
    });
    expect(windows.indoorStart?.wrapsYear).toBe(true);
    expect(windows.indoorStart?.earliest.month).toBe(12);
    expect(windows.indoorStart?.latest.month).toBe(1);
  });

  it('counts days in the real year, so 29 February only shifts leap years', () => {
    // 8 weeks before 15 April: 19 February in 2024, 18 February in 2025.
    expect(
      computeWindows({
        frost: typicalFrost,
        guidance: tomatoGuidance,
        daysToMaturity: 65,
        year: 2024,
      }).indoorStart?.earliest,
    ).toEqual({
      month: 2,
      day: 19,
    });
    expect(
      computeWindows({
        frost: typicalFrost,
        guidance: tomatoGuidance,
        daysToMaturity: 65,
        year: 2025,
      }).indoorStart?.earliest,
    ).toEqual({
      month: 2,
      day: 18,
    });
  });

  it('works out a southern season that wraps the year end', () => {
    const south = { lastFrost: { month: 9, day: 15 }, firstFrost: { month: 5, day: 10 } };
    const tomato = computeWindows({
      frost: south,
      guidance: tomatoGuidance,
      daysToMaturity: 65,
      year: 2025,
    });
    expect(tomato.transplant).toEqual({
      earliest: { month: 9, day: 22 },
      latest: { month: 9, day: 29 },
      wrapsYear: false,
    });
    expect(tomato.harvest).toEqual({
      earliest: { month: 11, day: 26 },
      latest: { month: 12, day: 3 },
      wrapsYear: false,
    });
    // Autumn spinach counts back from first frost on 10 May 2026, across no leap day.
    expect(
      computeWindows({ frost: south, guidance: spinachGuidance, daysToMaturity: 45, year: 2025 })
        .outdoorSow,
    ).toEqual({
      earliest: { month: 3, day: 15 },
      latest: { month: 3, day: 29 },
      wrapsYear: false,
    });
    // The same in a season whose autumn falls in leap year 2028.
    expect(
      computeWindows({ frost: south, guidance: spinachGuidance, daysToMaturity: 45, year: 2027 })
        .outdoorSow?.earliest,
    ).toEqual({
      month: 3,
      day: 15,
    });
  });
});

describe('seasonYear', () => {
  const north = { lastFrost: { month: 4, day: 15 }, firstFrost: { month: 10, day: 20 } };
  const south = { lastFrost: { month: 9, day: 15 }, firstFrost: { month: 5, day: 10 } };

  it('is this year in the north', () => {
    expect(seasonYear(north, new Date(2026, 0, 5))).toBe(2026);
    expect(seasonYear(north, new Date(2026, 11, 5))).toBe(2026);
  });

  it('is last year in the south until that season reaches first frost', () => {
    expect(seasonYear(south, new Date(2026, 1, 1))).toBe(2025);
    expect(seasonYear(south, new Date(2026, 4, 10))).toBe(2025);
    expect(seasonYear(south, new Date(2026, 4, 11))).toBe(2026);
    expect(seasonYear({ lastFrost: null, firstFrost: null }, new Date(2026, 1, 1))).toBe(2026);
  });
});

describe('windows where it rarely frosts', () => {
  const noFrost = { lastFrost: null, firstFrost: null };
  // Honolulu-like: 23–27 °C all year, coolest in winter.
  const warm = [23, 23, 23, 24, 25, 26, 27, 27, 27, 26, 25, 24];
  const tomatoTemps = { minC: 10, maxC: 35, minSoilC: 16 };
  const lettuceTemps = { minC: 4, maxC: 24, minSoilC: 4 };

  it('plants a warm crop all year, from the crop’s own method', () => {
    const w = computeWindows({
      frost: noFrost,
      guidance: tomatoGuidance,
      daysToMaturity: 65,
      year: 2026,
      warm: {
        monthlyMeanC: warm,
        sowingTemperature: tomatoTemps,
      },
    });
    expect(w.transplant).toEqual({
      earliest: { month: 1, day: 1 },
      latest: { month: 12, day: 31 },
      wrapsYear: false,
    });
    expect(w.outdoorSow).toBeNull();
    expect(w.indoorStart).toBeNull();
    expect(w.harvest?.earliest).toEqual({ month: 3, day: 7 });
  });

  it('gives a cool crop the cooler months, across the year end', () => {
    const fall = { frostAnchor: 'first' as const, weeksEarliest: -8, weeksLatest: -4 };
    const w = computeWindows({
      frost: noFrost,
      guidance: { ...spinachGuidance, fallSow: fall },
      daysToMaturity: 45,
      year: 2026,
      warm: {
        monthlyMeanC: warm,
        sowingTemperature: lettuceTemps,
      },
    });
    expect(w.outdoorSow).toEqual({
      earliest: { month: 12, day: 1 },
      latest: { month: 4, day: 30 },
      wrapsYear: true,
    });
    // A fall sowing counts from a frost that does not come here.
    expect(w.fallSow).toBeNull();
  });

  it('takes the longer of two runs of suitable months', () => {
    // Cool in Jan–Mar and again in Oct–Nov; too hot in between and in December.
    const twoSeasons = [20, 20, 20, 30, 30, 30, 30, 30, 30, 20, 20, 30];
    expect(Math.min(...twoSeasons)).toBeGreaterThanOrEqual(7);
    const w = computeWindows({
      frost: noFrost,
      guidance: spinachGuidance,
      daysToMaturity: null,
      year: 2026,
      warm: {
        monthlyMeanC: twoSeasons,
        sowingTemperature: lettuceTemps,
      },
    });
    expect(w.outdoorSow).toEqual({
      earliest: { month: 1, day: 1 },
      latest: { month: 3, day: 31 },
      wrapsYear: false,
    });
  });

  it('gives no window when no month suits, or the crop or place has no temperatures', () => {
    const empty = {
      indoorStart: null,
      outdoorSow: null,
      transplant: null,
      fallSow: null,
      harvest: null,
    };
    const hot = new Array<number>(12).fill(30);
    expect(
      computeWindows({
        frost: noFrost,
        guidance: spinachGuidance,
        daysToMaturity: 45,
        year: 2026,
        warm: {
          monthlyMeanC: hot,
          sowingTemperature: lettuceTemps,
        },
      }),
    ).toEqual(empty);
    expect(
      computeWindows({
        frost: noFrost,
        guidance: tomatoGuidance,
        daysToMaturity: 65,
        year: 2026,
        warm: {
          monthlyMeanC: warm,
          sowingTemperature: null,
        },
      }),
    ).toEqual(empty);
    expect(
      computeWindows({ frost: noFrost, guidance: tomatoGuidance, daysToMaturity: 65, year: 2026 }),
    ).toEqual(empty);
  });

  it('gives no warm window from a soil temperature alone, without a growing range', () => {
    const w = computeWindows({
      frost: noFrost,
      guidance: tomatoGuidance,
      daysToMaturity: 65,
      year: 2026,
      warm: {
        monthlyMeanC: warm,
        sowingTemperature: { minC: null, maxC: null, minSoilC: 16 },
      },
    });
    expect(w.transplant).toBeNull();
  });

  it('uses frost dates whenever the property has both', () => {
    const w = computeWindows({
      frost: typicalFrost,
      guidance: tomatoGuidance,
      daysToMaturity: 65,
      year: 2024,
      warm: {
        monthlyMeanC: warm,
        sowingTemperature: tomatoTemps,
      },
    });
    expect(w.transplant?.earliest).toEqual({ month: 4, day: 22 });
  });

  it('has windows with frost dates, or monthly temperatures where frost is rare', () => {
    expect(windowsAvailable(typicalFrost, null)).toBe(true);
    expect(windowsAvailable(noFrost, warm)).toBe(true);
    expect(windowsAvailable(noFrost, null)).toBe(false);
    expect(windowsAvailable(noFrost, [20])).toBe(false);
    // Frost dates cleared in a place with cold winters: no temperature windows.
    const temperate = [2, 4, 9, 14, 20, 25, 27, 26, 22, 15, 10, 4];
    expect(windowsAvailable(noFrost, temperate)).toBe(false);
    expect(
      computeWindows({
        frost: noFrost,
        guidance: tomatoGuidance,
        daysToMaturity: 65,
        year: 2026,
        warm: {
          monthlyMeanC: temperate,
          sowingTemperature: tomatoTemps,
        },
      }).transplant,
    ).toBeNull();
  });
});

describe('sowingPlan (succession planting, ADR 0037)', () => {
  const lettuce: GrowingGuidanceDto = {
    indoorStart: null,
    outdoorSow: { frostAnchor: 'last', weeksEarliest: -4, weeksLatest: 2 },
    transplant: { frostAnchor: 'last', weeksEarliest: -2, weeksLatest: 2 },
    fallSow: { frostAnchor: 'first', weeksEarliest: -8, weeksLatest: -4 },
  };

  const springOnly: GrowingGuidanceDto = { ...lettuce, fallSow: null };

  it('gives the spring and fall windows; a fall window ends at the last sowing', () => {
    expect(
      sowingPlan({
        frost: typicalFrost,
        guidance: lettuce,
        daysToMaturity: 45,
        frostTender: false,
        startMethod: 'direct_seed',
        year: 2024,
      }),
    ).toEqual({
      windows: [
        { from: '2024-03-18', to: '2024-04-29' },
        { from: '2024-08-25', to: '2024-09-22' },
      ],
      lastSowOn: '2024-09-22',
    });
  });

  it('without a fall window, counts back from first frost with the fall factor', () => {
    // First frost Oct 20; 45 days to maturity plus 14 days.
    expect(
      sowingPlan({
        frost: typicalFrost,
        guidance: springOnly,
        daysToMaturity: 45,
        frostTender: false,
        startMethod: 'direct_seed',
        year: 2024,
      }).lastSowOn,
    ).toBe('2024-08-22');
  });

  it('allows two weeks more for a crop frost kills, and uses the planting-out window for transplants', () => {
    const plan = sowingPlan({
      frost: typicalFrost,
      guidance: springOnly,
      daysToMaturity: 45,
      frostTender: true,
      startMethod: 'transplant',
      year: 2024,
    });
    expect(plan.windows).toEqual([{ from: '2024-04-01', to: '2024-04-29' }]);
    expect(plan.lastSowOn).toBe('2024-08-08');
  });

  it('has no last sowing without frost dates or days to maturity', () => {
    expect(
      sowingPlan({
        frost: typicalFrost,
        guidance: springOnly,
        daysToMaturity: null,
        frostTender: false,
        startMethod: 'direct_seed',
        year: 2024,
      }).lastSowOn,
    ).toBeNull();
    const plan = sowingPlan({
      frost: { lastFrost: null, firstFrost: null },
      guidance: lettuce,
      daysToMaturity: 45,
      frostTender: false,
      startMethod: 'direct_seed',
      year: 2024,
    });
    expect(plan).toEqual({ windows: [], lastSowOn: null });
  });
});
