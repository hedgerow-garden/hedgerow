import { expect, test } from '@playwright/test';
import { fixturePlace } from './fixture-place';
import { addFromCatalog, openPlanting } from './planner-helpers';
import { signedInPage } from './session';

/**
 * A property's own varieties (#308): a member adds one from Plan's Varieties,
 * picks it for a planting, which is then named by it, and cannot delete it
 * while the planting uses it.
 */
test('a member adds their own variety, plants it, and cannot delete it while it grows', async ({
  browser,
}) => {
  const stamp = crypto.randomUUID().slice(0, 8);
  const page = await signedInPage(browser, `varieties-${stamp}@example.com`);
  const garden = (await (
    await page.request.post('/api/gardens', { data: { name: 'Heirlooms', place: fixturePlace } })
  ).json()) as { id: string };

  await page.goto(`/gardens/${garden.id}/plantings`);
  await page
    .getByRole('navigation', { name: 'Garden' })
    .getByRole('link', { name: 'Varieties', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'Varieties', level: 2 })).toBeVisible();
  const own = page.getByRole('region', { name: 'Your varieties' });
  await expect(own).toContainText('No varieties of your own yet');

  const add = page.getByRole('region', { name: 'Add a variety' });
  await add.getByRole('textbox', { name: 'Search catalog' }).fill('Tomato');
  await add.getByRole('button', { name: 'Search catalog' }).click();
  const addCherry = page.getByRole('button', {
    name: 'Add a variety of Tomato (Cherry)',
    exact: true,
  });
  // The filter's locator is found inside each item, so it starts from the page.
  const cherry = add.getByRole('listitem').filter({ has: addCherry });
  await cherry.getByLabel('Name').fill("Gran's");
  await cherry.getByLabel('Days to harvest').fill('65');
  await addCherry.click();
  await expect(own.getByRole('listitem')).toContainText(
    "Tomato (Cherry): Gran's · 65 days to harvest",
  );

  await page
    .getByRole('navigation', { name: 'Garden' })
    .getByRole('link', { name: 'Plantings', exact: true })
    .click();
  await addFromCatalog(page, 'Tomato (Cherry)');
  const row = page.locator('article').filter({ hasText: 'Tomato (Cherry)' });
  await openPlanting(row);
  await row.getByLabel('Variety').selectOption({ label: "Gran's" });
  await row.getByRole('button', { name: 'Save planting' }).click();
  await expect(page.locator('article').filter({ hasText: "Tomato (Gran's)" })).toBeVisible();

  await page
    .getByRole('navigation', { name: 'Garden' })
    .getByRole('link', { name: 'Varieties', exact: true })
    .click();
  await own.getByRole('button', { name: "Delete Gran's" }).click();
  await own.getByRole('button', { name: "Confirm delete Gran's" }).click();
  await expect(page.getByRole('alert')).toContainText('use this variety');
  await expect(own.getByRole('listitem')).toContainText("Tomato (Cherry): Gran's");
});
