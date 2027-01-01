import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test as base, type Page } from '@playwright/test';

/**
 * Which web app code the Playwright suite runs in Chromium (#365). When
 * scripts/ci/e2e.sh sets E2E_WEB_COVERAGE_DIR, each page's V8 coverage of the
 * app's scripts is written there, one file per page, and
 * scripts/ci/coverage-e2e.mjs maps it to the sources. Otherwise these do
 * nothing.
 *
 * ponytail: only pages started here are measured: the `page` fixture (through
 * `test` below) and the pages session.ts opens. A page a test opens itself, or
 * closes before the test ends, is not. If CI reports a changed line untested
 * that such a page runs, open that page through the fixture instead.
 */
const DIR = process.env['E2E_WEB_COVERAGE_DIR'];
const ORIGIN = 'http://localhost:4200/';

const measured = new WeakSet<Page>();

/** Starts measuring a page, before it loads anything. */
export async function startCoverage(page: Page): Promise<void> {
  if (!DIR) return;
  await page.coverage.startJSCoverage({ resetOnNavigation: false });
  measured.add(page);
}

/** Writes what a page ran of the app's scripts, once, if it was measured and is open. */
export async function saveCoverage(page: Page): Promise<void> {
  if (!DIR || !measured.has(page) || page.isClosed()) return;
  measured.delete(page);
  const entries = await page.coverage.stopJSCoverage();
  const scripts = entries
    .filter((entry) => entry.url.startsWith(ORIGIN) && entry.url.endsWith('.js'))
    .map(({ url, functions }) => ({
      url,
      functions: functions.map((fn) =>
        fn.ranges.map((range) => [range.startOffset, range.endOffset, range.count]),
      ),
    }));
  mkdirSync(DIR, { recursive: true });
  writeFileSync(path.join(DIR, `${randomUUID()}.json`), JSON.stringify(scripts));
}

/** Playwright's `test`, with the `page` fixture measured. */
export const test = base.extend({
  page: async ({ page }, use) => {
    await startCoverage(page);
    await use(page);
    await saveCoverage(page);
  },
});
