// Screenshots for the website (hedgerow-garden.github.io, assets/). Not a test:
// it builds a demo property and saves four pages at 1280×800. Run it against a
// seeded stack (`npm run e2e:stack` in another terminal):
//
//   npm run screenshots                 saves to apps/web-e2e/screenshots/out/
//   SHOTS=/path npm run screenshots     saves to /path
//
// Then copy today.png, tasks.png, calendar.png, and plant.png into the site's
// assets/ and check their alt text still describes them.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  addTransplant,
  applyPlantSearch,
  confirmFixtureAddress,
  createSizedBed,
  openOverview,
  saveLayout,
  signedInPage,
  uniqueEmail,
} from '../src/planner-helpers';

const OUT = process.env['SHOTS'] ?? join(__dirname, 'out');

async function openBed(page: Page, name: string) {
  await openOverview(page);
  await page.getByRole('button', { name: `Open bed ${name}` }).click();
  await expect(page.getByRole('heading', { name: 'Bed View' })).toBeVisible();
}

/** Drags a catalog plant onto a bed at a fraction of its width. */
async function sow(page: Page, bedName: string, plant: string, across: number) {
  await applyPlantSearch(page, plant);
  const bed = page.locator(`[data-bed-name="${bedName}"]`);
  const box = (await bed.boundingBox())!;
  await page
    .getByRole('button', { name: `Place ${plant}` })
    .first()
    .dragTo(bed, {
      targetPosition: { x: Math.round(box.width * across), y: Math.round(box.height / 2) },
    });
  await saveLayout(page);
}

/** Drags a waiting transplant onto a bed at a fraction of its width. */
async function plantOut(page: Page, bedName: string, plant: string, across: number) {
  const bed = page.locator(`[data-bed-name="${bedName}"]`);
  const box = (await bed.boundingBox())!;
  await page
    .getByLabel('Waiting transplants')
    .getByRole('button', { name: plant })
    .dragTo(bed, {
      targetPosition: { x: Math.round(box.width * across), y: Math.round(box.height / 2) },
    });
  await saveLayout(page);
}

async function shoot(page: Page, name: string) {
  // Let fonts, icons, and late layout settle before the capture.
  await page.waitForLoadState('networkidle');
  await page.screenshot({ path: join(OUT, `${name}.png`) });
}

test('website screenshots', async ({ browser }) => {
  test.setTimeout(180_000);
  mkdirSync(OUT, { recursive: true });
  const page = await signedInPage(browser, uniqueEmail('screenshots'));
  await page.setViewportSize({ width: 1280, height: 800 });
  const api = page.context().request;

  await page.getByPlaceholder('Property name').fill('Maple Street');
  await confirmFixtureAddress(page);
  await page.getByRole('button', { name: 'Create property' }).click();
  await page.getByRole('link', { name: /Maple Street/ }).click();
  await page.waitForURL(/\/gardens\/[^/]+/);
  const gardenId = /\/gardens\/([^/?#]+)/.exec(page.url())![1];

  await openOverview(page);
  for (const [name, length, width] of [
    ['North', '10', '4'],
    ['South', '10', '4'],
    ['Herbs', '6', '3'],
  ]) {
    await createSizedBed(page, name, length, width);
    await saveLayout(page);
  }

  await page
    .locator('nav[aria-label="Garden"]')
    .getByRole('link', { name: 'Transplants', exact: true })
    .click();
  await addTransplant(page, 'Tomato (Cherry)');
  await addTransplant(page, 'Sweet pepper (California Wonder)');

  await openBed(page, 'North');
  await plantOut(page, 'North', 'Tomato (Cherry)', 0.25);
  await plantOut(page, 'North', 'Sweet pepper (California Wonder)', 0.7);
  await openBed(page, 'South');
  await sow(page, 'South', 'Lettuce (Buttercrunch)', 0.15);
  await sow(page, 'South', 'Carrot (Danvers)', 0.5);
  await sow(page, 'South', 'Kale (Lacinato)', 0.85);
  await openBed(page, 'Herbs');
  await sow(page, 'Herbs', 'Basil (Genovese)', 0.3);

  // Planted today, so feeding, watering, scouting, and weather alerts start.
  const today = await page.evaluate(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const layout = (await (await api.get(`/api/gardens/${gardenId}/layout`)).json()) as {
    plantings: Array<{ id: string; plantId: string; commonName: string }>;
  };
  for (const planting of layout.plantings) {
    const res = await api.patch(`/api/gardens/${gardenId}/plantings/${planting.id}`, {
      data: { plantedOn: today },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  }

  await page.locator('nav[aria-label="Garden"]').getByRole('link', { name: 'Calendar' }).click();
  await expect(page.getByRole('heading', { name: 'Planting calendar' })).toBeVisible();
  await shoot(page, 'calendar');

  await page
    .locator('nav[aria-label="Garden"]')
    .getByRole('link', { name: 'Tasks', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'Tasks', exact: true })).toBeVisible();
  // The list loads after the heading; wait for a Scout task's Found link.
  await expect(page.getByRole('link', { name: /^Found / }).first()).toBeVisible();
  await shoot(page, 'tasks');

  await page.goto('/today');
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await shoot(page, 'today');

  const tomato = layout.plantings.find((p) => p.commonName === 'Tomato')!;
  await page.goto(`/plants/${tomato.plantId}`);
  await expect(page.getByRole('heading', { name: 'When to sow' })).toBeVisible();
  await shoot(page, 'plant');
});
