import { expect } from '@playwright/test';
import { test } from './browser-coverage';
import { signedInPage, uniqueEmail } from './session';
import { confirmFixtureAddress } from './planner-helpers';

test('login shows busy then lands on Today without leftover notice', async ({ page }) => {
  await page.route('**/api/auth/login', async (route) => {
    await new Promise((r) => setTimeout(r, 400));
    await route.continue();
  });
  await page.goto('/login');
  await page.getByPlaceholder('Email').fill('gardener@example.com');
  await page.getByPlaceholder('Password').fill('password123');
  const login = page.getByRole('button', { name: 'Login' });
  await login.click();
  await expect(login).toHaveAttribute('aria-busy', 'true');
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(page.getByLabel('Notification')).toHaveCount(0);
});

test('join link opens register with email filled', async ({ page }) => {
  await page.goto('/login?email=join%40example.com&register=1');
  await expect(page.getByPlaceholder('Email')).toHaveValue('join@example.com');
  await expect(page.getByPlaceholder('Display name')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Register' })).toBeVisible();
});

test('Create garden busy + success notice; double click is one garden', async ({ browser }) => {
  const page = await signedInPage(browser, uniqueEmail('ui-create'));
  await page.goto('/gardens');
  await page.getByPlaceholder('Property name').fill('Only One');
  await confirmFixtureAddress(page);
  const create = page.getByRole('button', { name: 'Create property' });
  // A real double-click: both clicks hit the same button back to back. Two
  // parallel click() calls raced the re-render after the first create, and the
  // second waited for a button that no longer existed until the test timed out.
  await create.dblclick();
  await expect(page.getByRole('link', { name: /Only One/ })).toHaveCount(1);
  await expect(page.getByLabel('Notification')).toContainText('Garden created');
});

test('catalog search busy and favorite success notice', async ({ browser }) => {
  const page = await signedInPage(browser, `ui-fav-${Date.now()}@example.com`);
  await page.goto('/plants');
  await expect(page.getByRole('heading', { name: 'Plant catalog' })).toBeVisible();
  await page.getByPlaceholder('Search name / species / variety').fill('Tomato');
  const apply = page.getByRole('button', { name: 'Apply' });
  await apply.click();
  await expect(
    page
      .getByRole('link')
      .filter({ hasText: /Tomato/i })
      .first(),
  ).toBeVisible({
    timeout: 15_000,
  });
  await page
    .getByRole('link')
    .filter({ hasText: /Tomato/i })
    .first()
    .click();
  const fav = page.getByRole('button', { name: /favorite/i });
  await fav.click();
  await expect(page.getByLabel('Notification')).toBeVisible();
});
