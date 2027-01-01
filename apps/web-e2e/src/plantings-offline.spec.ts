import { test, expect, type Page } from '@playwright/test';
import { signedInPage as newUser } from './session';
import { createSizedBed, saveLayout, confirmFixtureAddress, openPlanting } from './planner-helpers';

async function clickPlantings(page: Page) {
  // exact: garden names like "Stale plantings" also match name: 'Plantings'
  await page.getByRole('link', { name: 'Plantings', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Plantings', exact: true })).toBeVisible();
}

async function openGardenPlantings(page: Page, gardenName: string | RegExp) {
  await page.getByRole('link', { name: gardenName }).click();
  await clickPlantings(page);
}

async function openPlantings(page: Page, name: string) {
  await page.goto('/gardens');
  await page.getByPlaceholder('Property name').fill(name);
  await confirmFixtureAddress(page);
  await page.getByRole('button', { name: 'Create property' }).click();
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await expect(page.getByRole('heading', { name: 'Garden Overview' })).toBeVisible();
  await createSizedBed(page, 'Raised bed 1');
  await saveLayout(page);
  await clickPlantings(page);
}

async function addFromCatalog(page: Page, name: string) {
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

async function abortPlantingApis(page: Page) {
  await page.route('**/api/gardens/**/plantings**', (route) => route.abort());
  await page.route('**/api/gardens/**/beds**', (route) => route.abort());
}

async function restorePlantingApis(page: Page) {
  await page.unroute('**/api/gardens/**/plantings**');
  await page.unroute('**/api/gardens/**/beds**');
}

test('offline cache stays readable and queued add syncs for another member', async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const stamp = Date.now();
  const owner = await newUser(browser, `plant-off-owner-${stamp}@example.com`);
  const friend = await newUser(browser, `plant-off-friend-${stamp}@example.com`);

  await openPlantings(owner, 'Offline plot');
  await addFromCatalog(owner, 'Tomato (Cherry)');
  await expect(owner.getByRole('heading', { name: 'Raised bed 1' })).toBeVisible();

  await abortPlantingApis(owner);
  await owner.reload({ waitUntil: 'domcontentloaded' });
  await expect(owner.locator('article').filter({ hasText: 'Tomato (Cherry)' })).toBeVisible();

  await addFromCatalog(owner, 'Basil (Genovese)');
  await expect(
    owner.locator('article').filter({ hasText: 'Basil (Genovese)' }).getByText('pending'),
  ).toBeVisible();

  await restorePlantingApis(owner);
  await owner.reload({ waitUntil: 'domcontentloaded' });
  await expect(owner.locator('article').filter({ hasText: 'Basil (Genovese)' })).toBeVisible();
  await expect(
    owner.locator('article').filter({ hasText: 'Basil (Genovese)' }).getByText('pending'),
  ).toHaveCount(0);

  await owner.getByRole('link', { name: 'Settings', exact: true }).click();
  await owner.locator('input[name="inviteEmail"]').fill(`plant-off-friend-${stamp}@example.com`);
  await owner.getByRole('button', { name: 'Invite' }).click();
  await expect(owner.getByText(`plant-off-friend-${stamp}@example.com`)).toBeVisible();

  await friend.goto('/gardens');
  await openGardenPlantings(friend, /Offline plot/);
  await expect(friend.locator('article').filter({ hasText: 'Basil (Genovese)' })).toBeVisible();
});

test('pending patch of a remotely deleted planting fails visibly and does not recreate', async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const stamp = Date.now();
  const owner = await newUser(browser, `plant-nr-a-${stamp}@example.com`);
  const friend = await newUser(browser, `plant-nr-b-${stamp}@example.com`);

  await openPlantings(owner, 'No resurrect');
  await addFromCatalog(owner, 'Tomato (Cherry)');
  await owner.getByRole('link', { name: 'Settings', exact: true }).click();
  await owner.locator('input[name="inviteEmail"]').fill(`plant-nr-b-${stamp}@example.com`);
  await owner.locator('select[name="inviteRole"]').selectOption('collaborator');
  await owner.getByRole('button', { name: 'Invite' }).click();
  await expect(owner.getByText(`plant-nr-b-${stamp}@example.com`)).toBeVisible();
  await clickPlantings(owner);

  await friend.goto('/gardens');
  await openGardenPlantings(friend, /No resurrect/);
  await expect(friend.locator('article').filter({ hasText: 'Tomato (Cherry)' })).toBeVisible();

  await abortPlantingApis(owner);
  const tomato = owner.locator('article').filter({ hasText: 'Tomato (Cherry)' }).first();
  await openPlanting(tomato);
  await fillDate(tomato.locator('input[name^="planted-"]'), '2026-05-01');
  await tomato.getByRole('button', { name: 'Save planting' }).click();
  await expect(tomato.getByText('pending')).toBeVisible();
  await addFromCatalog(owner, 'Basil (Genovese)');
  await expect(
    owner.locator('article').filter({ hasText: 'Basil (Genovese)' }).getByText('pending'),
  ).toBeVisible();

  const friendTomato = friend.locator('article').filter({ hasText: 'Tomato (Cherry)' });
  await openPlanting(friendTomato);
  await friendTomato.getByRole('button', { name: 'Remove Tomato (Cherry)' }).click();
  await friendTomato.getByRole('button', { name: 'Confirm remove' }).click();
  await expect(friend.locator('article').filter({ hasText: 'Tomato (Cherry)' })).toHaveCount(0);

  await restorePlantingApis(owner);
  await owner.reload({ waitUntil: 'domcontentloaded' });
  await expect(owner.getByText(/needs-attention/)).toBeVisible();
  await expect(owner.locator('article').filter({ hasText: 'Tomato (Cherry)' })).toHaveCount(0);
  await expect(owner.locator('article').filter({ hasText: 'Basil (Genovese)' })).toBeVisible();

  await friend.reload();
  await expect(friend.locator('article').filter({ hasText: 'Basil (Genovese)' })).toBeVisible();
  await expect(friend.locator('article').filter({ hasText: 'Tomato (Cherry)' })).toHaveCount(0);
});

test('a planting added offline and then edited offline reaches the server with its edit', async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const owner = await newUser(browser, `plant-off-edit-${Date.now()}@example.com`);
  await openPlantings(owner, 'Offline edit');
  const gardenId = /\/gardens\/([^/]+)\//.exec(owner.url())?.[1];
  // The add form shows once the list has loaded and been kept for offline use.
  await expect(owner.getByRole('textbox', { name: 'Search catalog to add' })).toBeVisible();

  await abortPlantingApis(owner);
  await addFromCatalog(owner, 'Basil (Genovese)');
  const basil = owner.locator('article').filter({ hasText: 'Basil (Genovese)' }).first();
  await expect(basil.getByText('pending')).toBeVisible();
  await openPlanting(basil);
  await fillDate(basil.locator('input[name^="planted-"]'), '2026-05-01');
  await basil.getByRole('button', { name: 'Save planting' }).click();
  // The card shows the planted day only once the edit is queued ("pending" was already there).
  await expect(basil.getByText(/^Planted /)).toBeVisible();

  await restorePlantingApis(owner);
  await owner.reload({ waitUntil: 'domcontentloaded' });
  // The page lists plantings only after sending the queue.
  await expect(basil.getByText(/^Planted /)).toBeVisible();

  const plantedOn = async () => {
    const saved = await owner.request.get(`/api/gardens/${gardenId}/plantings`, {
      timeout: 10_000,
    });
    expect(saved.ok(), await saved.text()).toBe(true);
    const { plantings } = (await saved.json()) as { plantings: { plantedOn: string | null }[] };
    return plantings.map((p) => p.plantedOn);
  };
  await expect.poll(plantedOn).toEqual(['2026-05-01']);
  await expect(basil.getByText('pending')).toBeHidden();
  await expect(owner.getByText(/needs-attention/)).toBeHidden();
});

test('viewer offline reads cache; removed collaborator drops cache after reconnect', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  const owner = await newUser(browser, `plant-stale-owner-${stamp}@example.com`);
  const viewer = await newUser(browser, `plant-stale-viewer-${stamp}@example.com`);
  const collab = await newUser(browser, `plant-stale-collab-${stamp}@example.com`);

  await openPlantings(owner, 'Stale plantings');
  await addFromCatalog(owner, 'Tomato (Cherry)');
  await owner.getByRole('link', { name: 'Settings', exact: true }).click();
  await owner.locator('input[name="inviteEmail"]').fill(`plant-stale-viewer-${stamp}@example.com`);
  await owner.locator('select[name="inviteRole"]').selectOption('viewer');
  await owner.getByRole('button', { name: 'Invite' }).click();
  await expect(owner.getByText(`plant-stale-viewer-${stamp}@example.com`)).toBeVisible();
  await owner.locator('input[name="inviteEmail"]').fill(`plant-stale-collab-${stamp}@example.com`);
  await owner.locator('select[name="inviteRole"]').selectOption('collaborator');
  await owner.getByRole('button', { name: 'Invite' }).click();
  await expect(owner.getByText(`plant-stale-collab-${stamp}@example.com`)).toBeVisible();

  await viewer.goto('/gardens');
  await openGardenPlantings(viewer, /Stale plantings/);
  await expect(viewer.locator('article').filter({ hasText: 'Tomato (Cherry)' })).toBeVisible();
  await abortPlantingApis(viewer);
  await viewer.reload({ waitUntil: 'domcontentloaded' });
  await expect(viewer.locator('article').filter({ hasText: 'Tomato (Cherry)' })).toBeVisible();
  await expect(viewer.getByRole('button', { name: 'Search catalog' })).toHaveCount(0);
  await expect(viewer.getByRole('button', { name: /Remove/ })).toHaveCount(0);
  await restorePlantingApis(viewer);

  await collab.goto('/gardens');
  await openGardenPlantings(collab, /Stale plantings/);
  await expect(collab.locator('article').filter({ hasText: 'Tomato (Cherry)' })).toBeVisible();
  const plantingsUrl = collab.url();
  await abortPlantingApis(collab);

  await owner
    .locator('li.row')
    .filter({ hasText: `plant-stale-collab-${stamp}@example.com` })
    .getByRole('button', { name: 'Remove' })
    .click();
  await expect(owner.getByText(`plant-stale-collab-${stamp}@example.com`)).toHaveCount(0);

  await restorePlantingApis(collab);
  await collab.goto(plantingsUrl);
  await expect(collab.getByText(/Garden unavailable or not found/i)).toBeVisible();
  await expect(collab.getByRole('button', { name: 'Search catalog' })).toHaveCount(0);
});
