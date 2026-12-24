import { test, expect, type Page } from '@playwright/test';
import { signedInPage as newUser } from './session';
import { confirmFixtureAddress, openPlanting, openTasks } from './planner-helpers';

async function abortReminders(page: Page) {
  await page.route('**/api/gardens/**/reminders**', (route) => route.abort());
}

async function restoreReminders(page: Page) {
  await page.unroute('**/api/gardens/**/reminders**');
}

async function openRemindersWithPlant(page: Page, gardenName: string) {
  await page.goto('/gardens');
  await page.getByPlaceholder('Property name').fill(gardenName);
  await confirmFixtureAddress(page);
  await page.getByRole('button', { name: 'Create property' }).click();
  await page.getByRole('link', { name: new RegExp(gardenName) }).click();
  await page.getByRole('link', { name: 'Plantings', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search catalog to add' }).fill('Tomato');
  await page.getByRole('button', { name: 'Search catalog' }).click();
  await page.getByRole('button', { name: 'Add Tomato (Cherry)' }).click();
  const tomato = page.locator('article').filter({ hasText: 'Tomato (Cherry)' }).first();
  await openPlanting(tomato);
  await tomato.locator('input[name^="planted-"]').evaluate((el) => {
    const field = el as HTMLInputElement;
    field.value = '2026-01-01';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  });
  // Wait for the save to reach the server: Reminders reads the planting date from it.
  await Promise.all([
    page.waitForResponse(
      (r) =>
        r.request().method() === 'PATCH' &&
        /\/plantings\/[^/]+$/.test(new URL(r.url()).pathname) &&
        r.ok(),
    ),
    tomato.getByRole('button', { name: 'Save planting' }).click(),
  ]);
  await openTasks(page);
  await expect(page.getByText('Harvest', { exact: true })).toBeVisible();
}

test('offline cache readable; pending complete syncs for another member', async ({ browser }) => {
  test.setTimeout(90_000);
  const stamp = Date.now();
  const owner = await newUser(browser, `rem-off-owner-${stamp}@example.com`);
  const friend = await newUser(browser, `rem-off-friend-${stamp}@example.com`);

  await openRemindersWithPlant(owner, 'Offline reminders');
  await abortReminders(owner);
  await owner.reload({ waitUntil: 'domcontentloaded' });
  await expect(owner.getByText('Harvest', { exact: true })).toBeVisible();

  await owner
    .locator('li')
    .filter({ hasText: 'Harvest' })
    .getByRole('button', { name: 'Complete' })
    .click();
  await expect(owner.getByText('pending')).toBeVisible();

  await restoreReminders(owner);
  await owner.reload({ waitUntil: 'domcontentloaded' });
  await expect(owner.getByText('pending')).toHaveCount(0);
  await expect(owner.getByText('Harvest', { exact: true })).toHaveCount(0);

  await owner.getByRole('link', { name: 'Settings', exact: true }).click();
  await owner.locator('input[name="inviteEmail"]').fill(`rem-off-friend-${stamp}@example.com`);
  await owner.getByRole('button', { name: 'Invite' }).click();
  await expect(owner.getByText(`rem-off-friend-${stamp}@example.com`)).toBeVisible();

  await friend.goto('/gardens');
  await expect(friend.getByRole('link', { name: /Offline reminders/ })).toBeVisible();
  await friend.getByRole('link', { name: /Offline reminders/ }).click();
  await friend.getByRole('link', { name: 'Tasks', exact: true }).click();
  await expect(friend.getByText('Harvest', { exact: true })).toHaveCount(0);
});

test('viewer offline reads cache; membership loss drops cache', async ({ browser }) => {
  test.setTimeout(90_000);
  const stamp = Date.now();
  const owner = await newUser(browser, `rem-off2-owner-${stamp}@example.com`);
  const collab = await newUser(browser, `rem-off2-collab-${stamp}@example.com`);

  await openRemindersWithPlant(owner, 'Membership loss');
  await owner.getByRole('link', { name: 'Settings', exact: true }).click();
  await owner.locator('input[name="inviteEmail"]').fill(`rem-off2-collab-${stamp}@example.com`);
  await owner.locator('select[name="inviteRole"]').selectOption('collaborator');
  await owner.getByRole('button', { name: 'Invite' }).click();
  await expect(owner.getByText(`rem-off2-collab-${stamp}@example.com`)).toBeVisible();

  await collab.goto('/gardens');
  await collab.getByRole('link', { name: /Membership loss/ }).click();
  await collab.getByRole('link', { name: 'Tasks', exact: true }).click();
  await expect(collab.getByText('Harvest', { exact: true })).toBeVisible();
  const remindersUrl = collab.url();

  await abortReminders(collab);
  await collab.reload({ waitUntil: 'domcontentloaded' });
  await expect(collab.getByText('Harvest', { exact: true })).toBeVisible();
  await expect(
    collab.locator('li').filter({ hasText: 'Harvest' }).getByRole('button', { name: 'Complete' }),
  ).toBeVisible();

  await owner.goto('/gardens');
  await owner.getByRole('link', { name: /Membership loss/ }).click();
  await owner.getByRole('link', { name: 'Settings', exact: true }).click();
  await owner.getByRole('button', { name: 'Remove' }).click();
  await expect(owner.getByText(`rem-off2-collab-${stamp}@example.com`)).toHaveCount(0);
  await restoreReminders(collab);
  await collab.goto(remindersUrl);
  await expect(collab.getByText(/Garden unavailable or not found/i)).toBeVisible();
});
