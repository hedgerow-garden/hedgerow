import { test, expect } from '@playwright/test';
import {
  confirmFixtureAddress,
  createSizedBed,
  newUser,
  openAdd,
  saveLayout,
} from './planner-helpers';
import { fixturePlace } from './fixture-place';

test('a tree gets its own mulched bed and stays out of a vegetable bed search', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const page = await newUser(browser, `orchard-${Date.now()}@example.com`);
  await page.goto('/gardens');
  await page.getByPlaceholder('Property name').fill('Home place');
  await confirmFixtureAddress(page);
  await page.getByRole('button', { name: 'Create property' }).click();
  await page.getByRole('link', { name: /Home place/ }).click();
  await expect(page.getByRole('heading', { name: 'Garden Overview' })).toBeVisible();

  await openAdd(page, 'Add tree');
  await saveLayout(page);
  // The new tree bed is selected; once saved, its settings are in the side panel.
  await page.locator('select[name="selectedMulch"]').selectOption('wood_chips');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(
    page.locator('li').filter({ hasText: 'Tree' }).getByText('Wood chips'),
  ).toBeVisible();

  await createSizedBed(page, 'Veg');
  await saveLayout(page);
  await page.getByRole('button', { name: 'Open bed Veg' }).click();
  await expect(page.getByRole('heading', { name: 'Bed View' })).toBeVisible();
  await page.getByLabel('Zone').selectOption({ label: 'Any zone' });
  await page.getByLabel('Search plants').fill('Tomato');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByRole('button', { name: 'Place Tomato (Cherry)' })).toBeVisible();
  await page.getByLabel('Search plants').fill('Honeycrisp');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByRole('button', { name: 'Place Apple (Honeycrisp)' })).toHaveCount(0);
});

test('a fruit row takes cane fruit and trees beside it', async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await newUser(browser, `fruit-row-${Date.now()}@example.com`);
  await page.goto('/gardens');
  await page.getByPlaceholder('Property name').fill('Cane place');
  await confirmFixtureAddress(page);
  await page.getByRole('button', { name: 'Create property' }).click();
  await page.getByRole('link', { name: /Cane place/ }).click();
  await expect(page.getByRole('heading', { name: 'Garden Overview' })).toBeVisible();

  await openAdd(page, 'Add fruit row');
  await saveLayout(page);
  await page.reload();
  await expect(page.locator('[data-area-kind="fruit"]')).toHaveText('Fruit garden');
  await page.getByRole('button', { name: 'Open bed Fruit row' }).click();
  await expect(page.getByRole('heading', { name: 'Bed View' })).toBeVisible();
  await page.getByLabel('Zone').selectOption({ label: 'Any zone' });
  await page.getByLabel('Search plants').fill('Raspberry');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByRole('button', { name: /^Place Raspberry/ }).first()).toBeVisible();
  await page.getByLabel('Search plants').fill('Apple');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByRole('button', { name: /^Place Apple/ }).first()).toBeVisible();
});

test('a tree bed takes the tree’s spacing on its rootstock', async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await newUser(browser, `rootstock-${Date.now()}@example.com`);
  await page.goto('/gardens');
  await page.getByPlaceholder('Property name').fill('Apple place');
  await confirmFixtureAddress(page);
  await page.getByRole('button', { name: 'Create property' }).click();
  await page.getByRole('link', { name: /Apple place/ }).click();
  await openAdd(page, 'Add tree');
  await saveLayout(page);
  await expect(page.locator('li').filter({ hasText: 'Tree' }).getByText('8 × 8 ft')).toBeVisible();

  await page.getByRole('button', { name: 'Open bed Tree' }).click();
  await page.getByLabel('Rootstock').selectOption({ label: 'Standard' });
  await page.getByLabel('Zone').selectOption({ label: 'Any zone' });
  await page.getByLabel('Search plants').fill('Honeycrisp');
  await page.getByRole('button', { name: 'Apply' }).click();
  await page
    .getByRole('button', { name: 'Place Apple (Honeycrisp)' })
    .dragTo(page.locator('[data-bed-name="Tree"]'));
  await expect(page.getByRole('img', { name: 'Apple (Honeycrisp)' })).toHaveCount(1);
  await saveLayout(page);

  // A standard apple needs about 20 ft; the planting records its rootstock.
  await page.getByRole('link', { name: 'Back to overview' }).click();
  await expect(
    page.locator('li').filter({ hasText: 'Tree' }).getByText('20 × 20 ft'),
  ).toBeVisible();

  // Named later as M.9, a dwarfing rootstock: the bed shrinks to a dwarf
  // apple's 7 ft, and M.9's brittle roots need a stake for life. A dwarf
  // apple grows 8–14 ft tall and first fruits in 2–3 years (#397).
  await page.getByRole('button', { name: 'Open bed Tree' }).click();
  await page.getByLabel('Rootstock').selectOption('M.9');
  await expect(page.getByText('Stake or trellis it for life.')).toBeVisible();
  await expect(page.getByText('About 8–14 ft tall; first fruit in 2–3 years.')).toBeVisible();
  await saveLayout(page);
  await page.getByRole('link', { name: 'Back to overview' }).click();
  await expect(page.locator('li').filter({ hasText: 'Tree' }).getByText('7 × 7 ft')).toBeVisible();
});

test('a tree on a rootstock too tender for the property is warned about, not blocked (#395)', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const page = await newUser(browser, `hardiness-${Date.now()}@example.com`);
  const created = await page.request.post('/api/gardens', {
    data: { name: 'Cold place', place: fixturePlace },
  });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const zoned = await page.request.patch(`/api/gardens/${id}`, { data: { hardinessZone: 3 } });
  expect(zoned.ok()).toBeTruthy();

  await page.goto(`/gardens/${id}/layout`);
  await openAdd(page, 'Add tree');
  await saveLayout(page);
  await page.getByRole('button', { name: 'Open bed Tree' }).click();
  await page.getByLabel('Rootstock').selectOption({ label: 'Standard' });
  await page.getByLabel('Zone').selectOption({ label: 'Any zone' });
  await page.getByLabel('Search plants').fill('Honeycrisp');
  await page.getByRole('button', { name: 'Apply' }).click();
  await page
    .getByRole('button', { name: 'Place Apple (Honeycrisp)' })
    .dragTo(page.locator('[data-bed-name="Tree"]'));
  await expect(page.getByRole('img', { name: 'Apple (Honeycrisp)' })).toHaveCount(1);
  await saveLayout(page);

  // An apple survives zone 3, but on Bud 9 only zone 4: a warning beside
  // the rootstock, and the plan still saves.
  const warning =
    'Apple on Bud 9 (B.9) is hardy to zone 4; this property is zone 3, so it may not survive the winter.';
  await page.getByLabel('Rootstock').selectOption('Bud 9 (B.9)');
  await expect(page.locator('og-bed-plant-panel').getByText(warning)).toBeVisible();
  await saveLayout(page);

  // The plan lists it with its other advice.
  await page.getByRole('link', { name: 'Back to overview' }).click();
  await expect(page.locator('.planner-alerts').getByText(warning)).toBeVisible();
});
