import { fixturePlace } from './fixture-place';
import { expect, test } from '@playwright/test';
import { expectBestOfThree } from './load-budget';
import { signedInPage } from './session';

test('plant search shows stand-ins within 2s without per-result plant GETs', async ({
  browser,
}) => {
  // Four budgets of up to three tries each.
  test.setTimeout(120_000);
  const page = await signedInPage(browser, `search-load-${Date.now()}@example.com`);
  const extra: string[] = [];
  page.on('request', (req) => {
    if (req.method() !== 'GET') return;
    const url = req.url();
    if (/\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(url)) return;
    if (/\/api\/plants\/[0-9a-f-]{36}(\?|$)/i.test(url)) extra.push(url);
  });

  // The catalog is interactive within 2 s, and a search shows results within
  // 2 s, each timed on its own as for Bed View below (#212, #228). A search is
  // timed from a freshly opened page, so a retry can't see the last results.
  const box = page.getByPlaceholder(/Search name/);
  const rows = page.locator('.card-list a.row');
  const openCatalog = async () => {
    await page.goto('/plants');
    await expect(box).toBeEditable();
  };
  const catalogMs = await expectBestOfThree('plants interactive', { run: openCatalog });
  const catalogSearchMs = await expectBestOfThree('plants search', {
    prepare: async () => {
      await openCatalog();
      await box.fill('a');
    },
    run: async () => {
      await page.getByRole('button', { name: 'Apply' }).click();
      await expect(rows.first()).toBeVisible();
    },
  });
  test.info().annotations.push({
    type: 'timing',
    description: `catalog ${catalogMs.join(',')} ms, search ${catalogSearchMs.join(',')} ms`,
  });
  expect(await rows.count()).toBeGreaterThanOrEqual(10);
  await expect(page.locator('.card-list .plant-icon img')).toHaveCount(await rows.count());
  expect(extra, extra.join('\n')).toEqual([]);

  const created = await page.request.post('/api/gardens', {
    data: { place: fixturePlace, name: 'Search panel' },
  });
  expect(created.status()).toBe(201);
  const garden = (await created.json()) as { id: string };
  const bedRes = await page.request.post(`/api/gardens/${garden.id}/beds`, {
    data: { id: crypto.randomUUID(), name: 'Panel bed', lengthInches: 96, widthInches: 48 },
  });
  expect(bedRes.status()).toBe(201);
  const bed = (await bedRes.json()) as { id: string };
  extra.length = 0;
  // Two budgets, as ADR 0013 sets them: Bed View is interactive within 2 s,
  // and a search there shows results within 2 s. Timing them as one sum
  // (load, typing, and search) failed on a busy runner (#212).
  const search = page.getByLabel('Search plants');
  const hits = page.locator('.plant-panel-list .row');
  const openPanel = async () => {
    await page.goto(`/gardens/${garden.id}/layout/beds/${bed.id}`);
    await expect(search).toBeEditable();
  };
  const panelMs = await expectBestOfThree('bed panel interactive', { run: openPanel });
  const searchMs = await expectBestOfThree('bed panel search', {
    prepare: async () => {
      await openPanel();
      await search.fill('a');
    },
    run: async () => {
      await page.getByRole('button', { name: 'Apply' }).click();
      await expect(hits.first()).toBeVisible();
    },
  });
  test.info().annotations.push({
    type: 'timing',
    description: `bed panel ${panelMs.join(',')} ms, search ${searchMs.join(',')} ms`,
  });
  expect(await hits.count()).toBeGreaterThanOrEqual(10);
  expect(extra, extra.join('\n')).toEqual([]);
});
