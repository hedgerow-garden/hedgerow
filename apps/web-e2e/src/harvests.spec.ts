import { readFileSync } from 'node:fs';
import { expect, test, type Locator } from '@playwright/test';
import { confirmFixtureAddress, openPlanting } from './planner-helpers';
import { signedInPage } from './session';

async function fillDate(input: Locator, value: string) {
  await input.evaluate((el, next) => {
    const field = el as HTMLInputElement;
    field.value = next;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

/** The UTC day `days` days before now, as the server dates it: `YYYY-MM-DD`. */
function daysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
}

test('harvests logged on a planting and on a Harvest task add up by crop, download as CSV, reach a calendar link, and restore from a backup archive', async ({
  browser,
}) => {
  const page = await signedInPage(browser, `harvests-${Date.now()}@example.com`);
  await page.getByPlaceholder('Property name').fill('Harvest plot');
  await confirmFixtureAddress(page);
  await page.getByRole('button', { name: 'Create property' }).click();
  await page.getByRole('link', { name: /Harvest plot/ }).click();
  await page.getByRole('link', { name: 'Plantings', exact: true }).first().click();
  await page.getByRole('textbox', { name: 'Search catalog to add' }).fill('Tomato');
  await page.getByRole('button', { name: 'Search catalog' }).click();
  await page.getByRole('button', { name: 'Add Tomato (Cherry)' }).click();

  // Planted 120 days ago, so its Harvest task is due on any day the test runs,
  // in January as in June. The season is the property's current one, this year.
  const y = new Date().getUTCFullYear();
  const plantedOn = daysAgo(120);
  const harvestedOn = daysAgo(1);
  const tomato = page.locator('article').filter({ hasText: 'Tomato (Cherry)' }).first();
  await openPlanting(tomato);
  await fillDate(tomato.locator('input[name^="planted-"]'), plantedOn);
  await Promise.all([
    page.waitForResponse((r) => r.request().method() === 'PATCH' && r.ok()),
    tomato.getByRole('button', { name: 'Save planting' }).click(),
  ]);

  await fillDate(tomato.locator('input[name="harvestOn"]'), harvestedOn);
  await tomato.locator('input[name="harvestWeight"]').fill('2');
  await tomato.getByRole('button', { name: 'Log harvest' }).click();
  await expect(page.getByText('Harvest of Tomato (Cherry) saved.')).toBeVisible();
  await expect(tomato.getByText('Total: 2 lb')).toBeVisible();

  await page.getByRole('link', { name: 'Tasks', exact: true }).click();
  const harvestTask = page
    .locator('li.row')
    .filter({ has: page.locator('.badge', { hasText: /^Harvest$/ }) });
  await harvestTask.locator('input[name^="count-"]').fill('5');
  await harvestTask.getByRole('button', { name: 'Complete' }).click();
  await expect(harvestTask).toHaveCount(0);

  await page.goto(page.url().replace(/reminders$/, 'harvests'));
  await expect(page.getByRole('heading', { name: 'Harvests' })).toBeVisible();
  await expect(page.locator('summary').filter({ hasText: 'Tomato' })).toContainText(
    '2 lb and 5 picked',
  );

  // Settings offers both spreadsheets (#301).
  await page.goto(page.url().replace(/harvests$/, 'configure'));
  const download = async (name: string) => {
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('link', { name }).click(),
    ]);
    const bytes = readFileSync(await file.path());
    return { name: file.suggestedFilename(), text: bytes.toString('utf8'), bytes };
  };
  const plantings = await download('Download plantings');
  expect(plantings.name).toMatch(/^harvest-plot-plantings-\d{4}-\d{2}-\d{2}\.csv$/);
  expect(plantings.text).toContain(`Tomato,Cherry,`);
  expect(plantings.text).toContain(`,${plantedOn},`);
  const harvests = await download('Download harvests');
  expect(harvests.text.split('\r\n')[0]).toBe(
    '\uFEFFDate,Plant,Variety,Season,Bed,Weight (lb),Picked,Planting ID',
  );
  expect(harvests.text).toMatch(new RegExp(`\\r\\n${harvestedOn},Tomato,Cherry,${y},[^,]*,2,`));

  // A calendar link, shown once, serves the property's tasks to a calendar app (ADR 0055).
  await page.getByRole('button', { name: 'Make a calendar link' }).click();
  const link = await page.getByRole('textbox', { name: 'Calendar link' }).inputValue();
  expect(link).toMatch(/\/api\/calendar\.ics\?token=[0-9a-f]{64}$/);
  const feed = await page.request.get(link);
  expect(feed.headers()['content-type']).toBe('text/calendar; charset=utf-8');
  expect(await feed.text()).toContain('BEGIN:VEVENT');
  await page.getByRole('button', { name: 'Turn off' }).click();
  await expect(page.getByRole('button', { name: 'Make a calendar link' })).toBeVisible();
  expect((await page.request.get(link)).status()).toBe(404);

  // A backup restores from Properties as a second property of the member's own (ADR 0056).
  const backup = await download('Download backup');
  expect(backup.name).toMatch(/^harvest-plot-backup-\d{4}-\d{2}-\d{2}\.tar$/);
  await page.getByRole('link', { name: 'Properties' }).first().click();
  await page.locator('og-restore-backup input[type="file"]').setInputFiles({
    name: backup.name,
    mimeType: 'application/x-tar',
    buffer: backup.bytes,
  });
  await expect(page.getByText('Restored as Harvest plot (restored).')).toBeVisible();
  await expect(page).toHaveURL(/\/gardens\/[^/]+\/layout$/);
  await page.getByRole('link', { name: 'Plantings', exact: true }).first().click();
  await expect(page.locator('article').filter({ hasText: 'Tomato (Cherry)' })).toHaveCount(1);
  await page.getByRole('link', { name: 'Properties' }).first().click();
  await page.locator('og-restore-backup input[type="file"]').setInputFiles({
    name: 'notes.json',
    mimeType: 'application/json',
    buffer: Buffer.from('not json'),
  });
  await expect(page.getByText('This file is not a Hedgerow backup')).toBeVisible();
});
