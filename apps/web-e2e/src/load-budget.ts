import { expect } from '@playwright/test';

/** ADR 0013's budget: a screen is interactive, or a search shows results, within 2 s. */
const BUDGET_MS = 2000;

/**
 * Times `run` up to three times and expects the best try inside the budget.
 * A shared CI runner adds a few hundred ms to some loads (2023 and 2124 ms on
 * main, #384), while a slower page slows every try, so a real regression still
 * fails. Stops at the first try inside the budget (#369).
 *
 * @param options - `prepare` puts the page back where a try starts and is not
 *   timed, such as reopening a page before timing a search on it; `run` is the
 *   timed part, waiting with the default timeout so a slow try is measured
 *   rather than thrown.
 * @returns Each try's time in ms, for the test's annotations.
 */
export async function expectBestOfThree(
  label: string,
  options: { prepare?: () => Promise<void>; run: () => Promise<void> },
): Promise<number[]> {
  const timings: number[] = [];
  for (let attempt = 0; attempt < 3 && !timings.some((ms) => ms < BUDGET_MS); attempt++) {
    await options.prepare?.();
    const started = Date.now();
    await options.run();
    timings.push(Date.now() - started);
  }
  expect(Math.min(...timings), `${label} ms=${timings.join(',')}`).toBeLessThan(BUDGET_MS);
  return timings;
}
