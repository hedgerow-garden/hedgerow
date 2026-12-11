import { test, expect, type Page } from '@playwright/test';
import { signedInPage as newUser } from './session';
import {
  saveGarden,
  openConfiguration,
  openCalendar,
  confirmFixtureAddress,
} from './planner-helpers';

// Six to four weeks before a 15 April last frost.
const INDOOR_TOMATO = 'Indoor Mar 4 – Mar 18';

async function createFrostGarden(page: Page, name: string) {
  await page.goto('/gardens');
  await page.getByPlaceholder('Property name').fill(name);
  await confirmFixtureAddress(page);
  await page.getByRole('button', { name: 'Create property' }).click();
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await openConfiguration(page);
  await page.locator('select[name="zone"]').selectOption({ label: 'Zone 7' });
  await page.locator('select[name="lastMonth"]').selectOption('4');
  await page.locator('input[name="lastDay"]').fill('15');
  await page.locator('select[name="firstMonth"]').selectOption('10');
  await page.locator('input[name="firstDay"]').fill('20');
  await saveGarden(page);
  await page.getByRole('link', { name: 'Calendar' }).click();
}

async function addFromCatalog(page: Page, name: string) {
  await page
    .getByRole('textbox', { name: 'Search catalog to add' })
    // Search by common name; a variety reads "Tomato (Cherry)".
    .fill(name.replace(/ \(.*\)$/, ''));
  await page.getByRole('button', { name: 'Search catalog' }).click();
  await page.getByRole('button', { name: `Add ${name}` }).click();
  await expect(page.locator('article').filter({ hasText: name })).toBeVisible();
}

test('cached calendar stays readable when calendar API is aborted', async ({ browser }) => {
  const page = await newUser(browser, `cal-off-${Date.now()}@example.com`);
  await createFrostGarden(page, 'Cached calendar');
  await addFromCatalog(page, 'Tomato (Cherry)');
  await expect(page.getByText(INDOOR_TOMATO)).toBeVisible();

  await page.route('**/api/gardens/**/calendar**', (route) => route.abort());
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('article').filter({ hasText: 'Tomato (Cherry)' })).toBeVisible();
  await expect(page.getByText(INDOOR_TOMATO)).toBeVisible();

  await page.getByRole('textbox', { name: 'Search catalog to add' }).fill('Spinach');
  await page.getByRole('button', { name: 'Search catalog' }).click();
  await page.getByRole('button', { name: 'Add Spinach (Bloomsdale)' }).click();
  await expect(page.getByText(/need to be online/i)).toBeVisible({ timeout: 5000 });
  await expect(page.locator('article').filter({ hasText: 'Spinach' })).toHaveCount(0);

  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.locator('input[name="lastDay"]').fill('29');
  await saveGarden(page);
  await page.unroute('**/api/gardens/**/calendar**');
  await page.getByRole('link', { name: 'Calendar' }).click();
  await expect(page.getByText(/Indoor Mar 18 – Apr 1/)).toBeVisible();
});

test('this-week emphasis follows view-time date on a cached calendar', async ({ browser }) => {
  const page = await newUser(browser, `cal-clock-${Date.now()}@example.com`);
  await page.clock.install({ time: new Date('2026-03-10T15:00:00') });
  await createFrostGarden(page, 'Clock bed');
  await addFromCatalog(page, 'Tomato (Cherry)');
  await expect(
    page.locator('article').filter({ hasText: 'Tomato (Cherry)' }).getByText('This week'),
  ).toBeVisible();

  await page.route('**/api/gardens/**/calendar**', (route) => route.abort());
  await page.clock.setFixedTime(new Date('2026-06-01T15:00:00'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  const tomato = page.locator('article').filter({ hasText: 'Tomato (Cherry)' });
  await expect(tomato).toBeVisible();
  await expect(tomato.getByText('This week')).toHaveCount(0);
});

test('removed member drops stale calendar cache after reconnect', async ({ browser }) => {
  const stamp = Date.now();
  const owner = await newUser(browser, `cal-stale-owner-${stamp}@example.com`);
  const friend = await newUser(browser, `cal-stale-friend-${stamp}@example.com`);

  await createFrostGarden(owner, 'Stale calendar');
  await addFromCatalog(owner, 'Tomato (Cherry)');
  await owner.getByRole('link', { name: 'Settings', exact: true }).click();
  await owner.locator('input[name="inviteEmail"]').fill(`cal-stale-friend-${stamp}@example.com`);
  await owner.getByRole('button', { name: 'Invite' }).click();
  await expect(owner.getByText(`cal-stale-friend-${stamp}@example.com`)).toBeVisible();

  await friend.goto('/gardens');
  await friend.getByRole('link', { name: /Stale calendar/ }).click();
  await openCalendar(friend);
  await expect(friend.locator('article').filter({ hasText: 'Tomato (Cherry)' })).toBeVisible();
  const calendarUrl = friend.url();

  await friend.route('**/api/gardens/**/calendar**', (route) => route.abort());
  await owner.getByRole('button', { name: 'Remove' }).click();
  await expect(owner.getByText(`cal-stale-friend-${stamp}@example.com`)).toHaveCount(0);

  await friend.unroute('**/api/gardens/**/calendar**');
  await friend.goto(calendarUrl);
  await expect(friend.getByText(/Garden unavailable or not found/i)).toBeVisible();
  await expect(friend.getByRole('button', { name: 'Search catalog' })).toHaveCount(0);
});
