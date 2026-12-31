import { expect, test } from '@playwright/test';
import { fixturePlace } from './fixture-place';
import { signedInPage } from './session';

/**
 * Seed packets (#307): a member reaches Seeds from the calendar, adds a packet
 * of the catalog's carrot, changes how much is left, and deletes it.
 */
test('a member adds a seed packet, changes how much is left, and deletes it', async ({
  browser,
}) => {
  const stamp = crypto.randomUUID().slice(0, 8);
  const page = await signedInPage(browser, `seeds-${stamp}@example.com`);
  const garden = (await (
    await page.request.post('/api/gardens', { data: { name: 'Seed shelf', place: fixturePlace } })
  ).json()) as { id: string };
  const year = new Date().getFullYear();

  await page.goto(`/gardens/${garden.id}/calendar`);
  await page
    .getByRole('navigation', { name: 'Garden' })
    .getByRole('link', { name: 'Seeds', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'Seeds', level: 2 })).toBeVisible();
  const packets = page.getByRole('region', { name: 'Packets' });
  await expect(packets).toContainText('No seed packets yet');

  const add = page.getByRole('region', { name: 'Add a packet' });
  await add.getByRole('textbox', { name: 'Search catalog' }).fill('Carrot');
  await add.getByRole('button', { name: 'Search catalog' }).click();
  const carrot = add
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: 'Add Carrot packet', exact: true }) });
  await carrot.getByLabel('Packed for').fill(String(year));
  await carrot.getByLabel('Seeds').fill('500');
  await carrot.getByRole('button', { name: 'Add Carrot packet', exact: true }).click();
  await expect(packets.getByRole('listitem')).toContainText(
    `Carrot · packed for ${year} · 500 seeds`,
  );

  await packets.getByRole('button', { name: 'Edit Carrot packet' }).click();
  await packets.getByLabel('Seeds').fill('300');
  await packets.getByRole('button', { name: 'Save' }).click();
  await expect(packets.getByRole('listitem')).toContainText(
    `Carrot · packed for ${year} · 300 seeds`,
  );

  await packets.getByRole('button', { name: 'Delete Carrot packet' }).click();
  await packets.getByRole('button', { name: 'Confirm delete Carrot packet' }).click();
  await expect(packets).toContainText('No seed packets yet');
});
