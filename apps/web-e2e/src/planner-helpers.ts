import { expect, type Locator, type Page } from '@playwright/test';
import { signedInPage } from './session';

export { signedInContext, signedInPage, uniqueEmail } from './session';

const WASHINGTON_ADDRESS = '1600 Pennsylvania Avenue NW, Washington, DC';

/** Look up the fixture street so Create garden can enable. */
export async function confirmFixtureAddress(page: Page) {
  const address = page.getByPlaceholder('Garden address');
  if ((await address.inputValue()) === '') {
    await address.fill(WASHINGTON_ADDRESS);
  }
  await page.getByRole('button', { name: 'Look up address' }).click();
  await expect(page.locator('.garden-map')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create property' })).toBeEnabled();
}

/** API register + cookie. Does not open `/login`. */
export async function newUser(browser: Parameters<typeof signedInPage>[0], email: string) {
  return signedInPage(browser, email);
}

/** Walk the registration screen. Auth-screen checks only. */
export async function registerViaUi(page: Page, email: string) {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Need an account?' }).click();
  await page.getByPlaceholder('Display name').fill('E2E');
  await page.getByPlaceholder('Email').fill(email);
  await page.getByPlaceholder('Password').fill('password123');
  await page.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByRole('heading', { name: 'Properties' })).toBeVisible();
}

/**
 * The plan saves itself after each edit; wait until it says it has. An edit
 * marks the plan unsaved at once, but Angular renders that a moment later, so
 * let one frame paint first or a stale "All changes saved" would match.
 */
export async function saveLayout(page: Page) {
  await page.evaluate(
    () => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done))),
  );
  await expect(page.getByText('All changes saved')).toBeVisible();
}

/** Wait for the garden PATCH to finish before navigating away. */
export async function saveGarden(page: Page) {
  const pending = page.waitForResponse((res) => {
    const path = new URL(res.url()).pathname;
    return res.request().method() === 'PATCH' && /\/api\/gardens\/[^/]+$/.test(path);
  });
  await page.getByRole('button', { name: 'Save garden' }).click();
  expect((await pending).ok()).toBeTruthy();
}

export async function addFromCatalog(page: Page, name: string) {
  await page
    .getByRole('textbox', { name: 'Search catalog to add' })
    // Search by common name; a variety reads "Tomato (Cherry)".
    .fill(name.replace(/ \(.*\)$/, ''));
  await page.getByRole('button', { name: 'Search catalog' }).click();
  await page.getByRole('button', { name: `Add ${name}` }).click();
  await expect(page.locator('article').filter({ hasText: name }).first()).toBeVisible();
}

export async function applyPlantSearch(page: Page, name: string) {
  await page.getByLabel('Search plants').fill(name.replace(/ \(.*\)$/, ''));
  await page.getByRole('button', { name: 'Apply' }).click();
}

export async function openPlantingsFromGarden(page: Page) {
  await page
    .locator('nav[aria-label="Garden"]')
    .getByRole('link', { name: 'Plantings', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'Plantings' })).toBeVisible();
}

/** Garden-card navigation lands on Overview. Wait for that before leaving it. */
export async function openCalendar(page: Page) {
  await expect(page.getByRole('heading', { name: 'Garden Overview' })).toBeVisible();
  await page.locator('nav[aria-label="Garden"]').getByRole('link', { name: 'Calendar' }).click();
  await expect(page.getByRole('heading', { name: 'Planting calendar' })).toBeVisible();
}

export async function openOverview(page: Page) {
  await page
    .locator('nav[aria-label="Garden"]')
    .getByRole('link', { name: 'Plan', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'Garden Overview' })).toBeVisible();
}

// The property nav always has Settings and Tasks. Clicking waits for the link;
// checking isVisible() first read the page before it had drawn the nav.
export async function openConfiguration(page: Page) {
  await page
    .locator('nav[aria-label="Garden"]')
    .getByRole('link', { name: 'Settings', exact: true })
    .click();
  await expect(page.getByRole('navigation', { name: 'Settings sections' })).toBeVisible();
}

/** Opens a property's Tasks page from its nav. */
export async function openTasks(page: Page) {
  await page
    .locator('nav[aria-label="Garden"]')
    .getByRole('link', { name: 'Tasks', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'Tasks' })).toBeVisible();
}

export async function inviteViewer(owner: Page, email: string) {
  await openConfiguration(owner);
  await owner.locator('input[name="inviteEmail"]').fill(email);
  await owner.locator('select[name="inviteRole"]').selectOption('viewer');
  await owner.getByRole('button', { name: 'Invite' }).click();
  await expect(owner.getByText(email)).toBeVisible();
}

/** Opens the planner's Add menu, unless it is open already. */
export async function openAddMenu(page: Page) {
  const add = page.getByRole('button', { name: 'Add', exact: true });
  if ((await add.getAttribute('aria-expanded')) !== 'true') await add.click();
}

/** Chooses an item from the planner's Add menu, such as "Add tree" or "Add walkway". */
export async function openAdd(page: Page, item: string) {
  await openAddMenu(page);
  await page.getByRole('button', { name: item, exact: true }).click();
}

export async function createSizedBed(page: Page, name: string, length = '8', width = '4') {
  const vegetable = page.locator('[data-area-kind="vegetable"]');
  await openAddMenu(page);
  const addVegetable = page.getByRole('button', { name: 'Add vegetable garden' });
  // count() does not wait. The item stays disabled until areas have loaded,
  // so the count below reflects saved areas, not a list still in flight.
  await expect(addVegetable).toBeEnabled();
  if ((await vegetable.count()) === 0) {
    await addVegetable.click();
    await expect(vegetable).toBeVisible();
  }
  await openAdd(page, 'Add bed');
  await page.getByPlaceholder('Bed name').fill(name);
  await page.locator('input[name="newLength"]').fill(length);
  await page.locator('input[name="newWidth"]').fill(width);
  await page.getByRole('button', { name: 'Create bed' }).click();
}

export async function addTransplant(page: Page, name: string, date = '2026-03-01') {
  await expect(page.getByRole('heading', { name: 'Transplants', exact: true })).toBeVisible();
  const search = page.locator('input[name="transplantSearch"]');
  await expect(search).toBeVisible();
  await search.fill(name.replace(/ \(.*\)$/, ''));
  await page.getByRole('button', { name: 'Search catalog' }).click();
  const add = page.getByRole('button', { name: `Add transplant ${name}` });
  await expect(add).toBeVisible();
  await page.locator('li').filter({ hasText: name }).locator('input[type="date"]').fill(date);
  await add.click();
  await expect(page.getByText(`${name} · started`, { exact: false })).toBeVisible();
}

/** Opens a planting's editor on the Plantings page, unless it is already open. */
export async function openPlanting(row: Locator) {
  const edit = row.getByRole('button', { name: /^Edit / });
  await expect(edit).toBeVisible();
  if ((await edit.getAttribute('aria-expanded')) !== 'true') await edit.click();
}
