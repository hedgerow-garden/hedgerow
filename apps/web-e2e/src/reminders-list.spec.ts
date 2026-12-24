import { test, expect, type Page } from '@playwright/test';
import { signedInPage as newUser } from './session';
import { addTransplant, confirmFixtureAddress, openPlanting, openTasks } from './planner-helpers';

async function openReminders(page: Page, name: string) {
  await page.goto('/gardens');
  await page.getByPlaceholder('Property name').fill(name);
  await confirmFixtureAddress(page);
  await page.getByRole('button', { name: 'Create property' }).click();
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await page.getByRole('link', { name: 'Tasks', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tasks' })).toBeVisible();
}

async function addFromCatalog(page: Page, name: string) {
  await page.getByRole('link', { name: 'Plantings', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Search catalog to add' })
    // Search by common name; a variety reads "Tomato (Cherry)".
    .fill(name.replace(/ \(.*\)$/, ''));
  await page.getByRole('button', { name: 'Search catalog' }).click();
  await page.getByRole('button', { name: `Add ${name}` }).click();
  await expect(page.locator('article').filter({ hasText: name }).first()).toBeVisible();
}

async function fillDate(input: ReturnType<Page['locator']>, value: string) {
  await input.evaluate((el, next) => {
    const field = el as HTMLInputElement;
    field.value = next;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

test('reminders list: harvest, one water reminder, empty CTA, viewer read-only', async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const stamp = Date.now();
  const owner = await newUser(browser, `rem-list-owner-${stamp}@example.com`);
  const viewer = await newUser(browser, `rem-list-viewer-${stamp}@example.com`);

  await openReminders(owner, 'Reminder list');
  await expect(owner.getByText('Record plantings to see care reminders.')).toBeVisible();

  await addFromCatalog(owner, 'Tomato (Cherry)');
  const tomato = owner.locator('article').filter({ hasText: 'Tomato (Cherry)' }).first();
  await openPlanting(tomato);
  await fillDate(tomato.locator('input[name^="planted-"]'), '2026-01-01');
  // Wait for the save to reach the server: Reminders reads the planting date from it.
  await Promise.all([
    owner.waitForResponse(
      (r) =>
        r.request().method() === 'PATCH' &&
        /\/plantings\/[^/]+$/.test(new URL(r.url()).pathname) &&
        r.ok(),
    ),
    tomato.getByRole('button', { name: 'Save planting' }).click(),
  ]);

  await openTasks(owner);
  await expect(owner.getByText('Harvest', { exact: true })).toBeVisible();
  // Watering since January is one overdue reminder, not one per missed week.
  await expect(
    owner.locator('li').filter({ hasText: 'Tomato (Cherry)' }).getByText('Water', { exact: true }),
  ).toHaveCount(1);

  await owner.getByRole('link', { name: 'Settings', exact: true }).click();
  await owner.locator('input[name="inviteEmail"]').fill(`rem-list-viewer-${stamp}@example.com`);
  await owner.locator('select[name="inviteRole"]').selectOption('viewer');
  await owner.getByRole('button', { name: 'Invite' }).click();
  await expect(owner.getByText(`rem-list-viewer-${stamp}@example.com`)).toBeVisible();
  await owner.getByRole('link', { name: 'Tasks', exact: true }).click();
  await expect(
    owner.locator('li').filter({ hasText: 'Harvest' }).getByRole('button', { name: 'Complete' }),
  ).toBeVisible();

  await viewer.goto('/gardens');
  await viewer.getByRole('link', { name: /Reminder list/ }).click();
  await viewer.getByRole('link', { name: 'Tasks', exact: true }).click();
  await expect(viewer.getByText('Harvest', { exact: true })).toBeVisible();
  await expect(
    viewer.locator('li').filter({ hasText: 'Harvest' }).getByRole('button', { name: 'Complete' }),
  ).toHaveCount(0);
});

test('garden reminders list does not include indoor-only transplant tasks', async ({ browser }) => {
  test.setTimeout(60_000);
  const owner = await newUser(browser, `rem-indoor-${Date.now()}@example.com`);
  await owner.goto('/gardens');
  await owner.getByPlaceholder('Property name').fill('Indoor split');
  await confirmFixtureAddress(owner);
  await owner.getByRole('button', { name: 'Create property' }).click();
  await owner.getByRole('link', { name: /Indoor split/ }).click();
  await owner.getByRole('link', { name: 'Plan', exact: true }).click();
  await owner.getByRole('link', { name: 'Transplants' }).click();
  await addTransplant(owner, 'Tomato (Cherry)');
  await owner.getByRole('link', { name: 'Plan', exact: true }).click();
  await owner.getByRole('link', { name: 'Settings', exact: true }).click();
  await owner.getByRole('link', { name: 'Tasks', exact: true }).click();
  await expect(owner.getByRole('heading', { name: 'Tasks' })).toBeVisible();
  await expect(owner.locator('li').filter({ hasText: 'Tomato (Cherry)' })).toHaveCount(0);
});
