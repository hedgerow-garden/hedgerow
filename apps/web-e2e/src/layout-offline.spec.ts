import { test, expect } from '@playwright/test';
import {
  addTransplant,
  createSizedBed,
  newUser,
  openOverview,
  saveLayout,
  confirmFixtureAddress,
  openAdd,
} from './planner-helpers';

test('cached layout stays readable when layout API is aborted', async ({ browser }) => {
  test.setTimeout(90_000);
  const page = await newUser(browser, `layout-off-${Date.now()}@example.com`);
  await page.goto('/gardens');
  await page.getByPlaceholder('Property name').fill('Cached layout');
  await confirmFixtureAddress(page);
  await page.getByRole('button', { name: 'Create property' }).click();
  await page.getByRole('link', { name: /Cached layout/ }).click();
  await openOverview(page);
  await createSizedBed(page, 'Raised bed 1');
  await saveLayout(page);
  await expect(page.getByText('8 × 4 ft · 0°')).toBeVisible();

  await page.route('**/api/gardens/**/layout**', (route) => route.abort());
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByText('8 × 4 ft · 0°')).toBeVisible();

  await page.context().setOffline(true);
  await page.getByRole('button', { name: 'Edit bed Raised bed 1' }).click();
  await page.locator('input[name="originX"]').fill('1');
  await expect(page.getByText(/need to be online/i)).toBeVisible({ timeout: 5000 });
  await expect(page.getByText('All changes saved')).toBeVisible();

  await openAdd(page, 'Add bed');
  await page.getByPlaceholder('Bed name').fill('Offline bed');
  await page.getByRole('button', { name: 'Create bed' }).click();
  await expect(page.getByText(/need to be online/i)).toBeVisible({ timeout: 5000 });
  await expect(page.getByRole('button', { name: 'Open bed Offline bed' })).toHaveCount(0);
  await page.context().setOffline(false);
});

test('viewer offline reads cache; removed member drops stale layout cache', async ({ browser }) => {
  test.setTimeout(90_000);
  const stamp = Date.now();
  const owner = await newUser(browser, `layout-stale-owner-${stamp}@example.com`);
  const friend = await newUser(browser, `layout-stale-friend-${stamp}@example.com`);

  await owner.goto('/gardens');
  await owner.getByPlaceholder('Property name').fill('Stale layout');
  await confirmFixtureAddress(owner);
  await owner.getByRole('button', { name: 'Create property' }).click();
  await owner.getByRole('link', { name: /Stale layout/ }).click();
  await openOverview(owner);
  await createSizedBed(owner, 'East', '4', '2');
  await saveLayout(owner);
  await expect(owner.getByText('4 × 2 ft · 0°')).toBeVisible();

  await owner.getByRole('link', { name: 'Settings', exact: true }).click();
  await owner.locator('input[name="inviteEmail"]').fill(`layout-stale-friend-${stamp}@example.com`);
  await owner.locator('select[name="inviteRole"]').selectOption('viewer');
  await owner.getByRole('button', { name: 'Invite' }).click();
  await expect(owner.getByText(`layout-stale-friend-${stamp}@example.com`)).toBeVisible();

  await friend.goto('/gardens');
  await friend.getByRole('link', { name: /Stale layout/ }).click();
  await openOverview(friend);
  await expect(friend.getByText('4 × 2 ft · 0°')).toBeVisible();
  await expect(friend.getByRole('button', { name: 'Undo' })).toHaveCount(0);
  const layoutUrl = friend.url();

  await friend.route('**/api/gardens/**/layout**', (route) => route.abort());
  await friend.reload({ waitUntil: 'domcontentloaded' });
  await expect(friend.getByText('4 × 2 ft · 0°')).toBeVisible();
  await expect(friend.getByRole('button', { name: 'Undo' })).toHaveCount(0);

  await owner.getByRole('button', { name: 'Remove' }).click();
  await expect(owner.getByText(`layout-stale-friend-${stamp}@example.com`)).toHaveCount(0);

  await friend.unroute('**/api/gardens/**/layout**');
  await friend.goto(layoutUrl);
  await expect(friend.getByText(/Garden unavailable or not found/i)).toBeVisible();
  await expect(friend.getByRole('button', { name: 'Undo' })).toHaveCount(0);
});

test('422 PUT does not overwrite the last valid layout cache', async ({ browser }) => {
  test.setTimeout(90_000);
  const page = await newUser(browser, `layout-422-${Date.now()}@example.com`);
  await page.goto('/gardens');
  await page.getByPlaceholder('Property name').fill('Gate cache');
  await confirmFixtureAddress(page);
  await page.getByRole('button', { name: 'Create property' }).click();
  await page.getByRole('link', { name: /Gate cache/ }).click();
  await openOverview(page);
  await createSizedBed(page, 'East');
  await saveLayout(page);

  await page.getByRole('link', { name: 'Transplants' }).click();
  await addTransplant(page, 'Tomato (Cherry)');
  await page.getByRole('link', { name: 'Plan', exact: true }).click();
  await page.getByRole('button', { name: 'Open bed East' }).click();
  await page
    .getByLabel('Waiting transplants')
    .getByRole('button', { name: 'Tomato (Cherry)' })
    .dragTo(page.locator('[data-bed-name="East"]'));
  await saveLayout(page);

  await page.getByRole('link', { name: 'Back to overview' }).click();
  await page.getByRole('link', { name: 'Transplants' }).click();
  await addTransplant(page, 'Basil (Genovese)');
  await page.getByRole('link', { name: 'Plan', exact: true }).click();
  await page.getByRole('button', { name: 'Open bed East' }).click();
  await page
    .getByLabel('Waiting transplants')
    .getByRole('button', { name: 'Basil (Genovese)' })
    .dragTo(page.locator('[data-bed-name="East"]'));
  await expect(page.getByLabel('Notification')).toContainText('Too close to another plant');
  await expect(
    page.getByLabel('Waiting transplants').getByRole('button', { name: 'Basil (Genovese)' }),
  ).toBeVisible();

  await page.route('**/api/gardens/**/layout**', async (route) => {
    if (route.request().method() === 'PUT') {
      return route.fulfill({
        status: 422,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { code: 'VALIDATION_ERROR', message: 'Layout has spacing or fit problems' },
        }),
      });
    }
    return route.continue();
  });
  const tomato = page.getByRole('img', { name: 'Tomato (Cherry)' });
  const box = await tomato.boundingBox();
  expect(box).toBeTruthy();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width / 2 + 24, box!.y + box!.height / 2, { steps: 8 });
  await page.mouse.up();
  // The autosave is refused by the server and says why.
  await expect(page.getByText('Layout has spacing or fit problems')).toBeVisible();

  await page.unroute('**/api/gardens/**/layout**');
  await page.getByRole('link', { name: 'Back to overview' }).click();
  await expect(page.getByRole('heading', { name: 'Garden Overview' })).toBeVisible();
  await page.route('**/api/gardens/**/layout**', (route) => {
    if (route.request().method() === 'GET') return route.abort();
    return route.continue();
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByText('8 × 4 ft · 0°')).toBeVisible();
  await expect(page.getByText('Too close')).toHaveCount(0);
});

test('offline Overview/Bed/Transplant mutations stay unchanged', async ({ browser }) => {
  test.setTimeout(90_000);
  const page = await newUser(browser, `layout-off-mutate-${Date.now()}@example.com`);
  await page.goto('/gardens');
  await page.getByPlaceholder('Property name').fill('Offline mutate');
  await confirmFixtureAddress(page);
  await page.getByRole('button', { name: 'Create property' }).click();
  await page.getByRole('link', { name: /Offline mutate/ }).click();
  await openOverview(page);
  await createSizedBed(page, 'East');
  await saveLayout(page);

  await page.context().setOffline(true);
  await openAdd(page, 'Add bed');
  await page.getByPlaceholder('Bed name').fill('Offline bed');
  await page.locator('input[name="newLength"]').fill('4');
  await page.locator('input[name="newWidth"]').fill('2');
  await page.getByRole('button', { name: 'Create bed' }).click();
  await expect(page.getByText(/need to be online/i)).toBeVisible({ timeout: 5000 });
  await expect(page.getByRole('button', { name: 'Open bed Offline bed' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Edit bed East' }).click();
  await page.getByRole('button', { name: 'Delete bed East' }).click();
  await page.getByRole('button', { name: 'Confirm delete East' }).click();
  await expect(page.getByText(/need to be online/i)).toBeVisible({ timeout: 5000 });
  await expect(page.getByRole('button', { name: 'Open bed East' })).toHaveCount(1);

  await page.context().setOffline(false);
  // An error notice stays until dismissed.
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await page.getByRole('link', { name: 'Transplants' }).click();
  await expect(page.getByRole('heading', { name: 'Transplants', exact: true })).toBeVisible();
  // The heading shows before the list loads; going offline mid-load leaves no search form.
  const search = page.locator('input[name="transplantSearch"]');
  await expect(search).toBeVisible();
  await page.context().setOffline(true);
  await search.fill('Tomato');
  await page.getByRole('button', { name: 'Search catalog' }).click();
  await expect(page.getByText(/need to be online/i)).toBeVisible({ timeout: 5000 });
  await page.context().setOffline(false);
});
