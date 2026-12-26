import { test, expect } from '@playwright/test';
import { signedInPage } from './session';
import { openConfiguration, saveGarden } from './planner-helpers';

// #506: a household whose address is not in OpenStreetMap can still make a property.

test('creates a property without a location and types its climate in', async ({ browser }) => {
  const page = await signedInPage(browser, `no-place-${Date.now()}@example.com`);
  await page.goto('/gardens');
  await page.getByPlaceholder('Property name').fill('Off the map');
  await expect(page.getByRole('button', { name: 'Create property' })).toBeDisabled();
  await page.getByRole('button', { name: 'Create it without a location' }).click();
  await expect(page.getByText(/Enter the zone and frost dates on the property/)).toBeVisible();
  await page.getByRole('button', { name: 'Create property' }).click();

  await expect(page.getByText('Next: set up your new property')).toBeVisible();
  await page.getByRole('button', { name: 'Start setup' }).click();
  await expect(
    page.getByText('This property has no location, so its climate could not be looked up.'),
  ).toBeVisible();

  await page.goto('/gardens');
  await page.getByRole('link', { name: /Off the map/ }).click();
  await openConfiguration(page);
  await expect(page.getByText('No address is set')).toBeVisible();
  await page.locator('select[name="zone"]').selectOption({ label: 'Zone 6' });
  await saveGarden(page);
  await page.reload();
  await expect(page.locator('select[name="zone"] option:checked')).toHaveText('Zone 6');
});

test('pins a property near a town and gets its climate', async ({ browser }) => {
  const page = await signedInPage(browser, `pin-${Date.now()}@example.com`);
  await page.goto('/gardens');
  await page.getByPlaceholder('Property name').fill('Pinned garden');
  await page.getByRole('button', { name: 'Pin it on a map' }).click();
  await expect(page.locator('.place-pin-map.leaflet-container')).toBeVisible();

  // At world zoom a pin would mean nothing.
  await page.getByRole('button', { name: 'Use this spot' }).click();
  await expect(page.getByText('Zoom in until you can see your garden')).toBeVisible();

  await page.getByLabel('Nearby town or village').fill('Washington, DC');
  await page.getByRole('button', { name: 'Find on the map' }).click();
  await expect(page.getByLabel('Latitude')).toHaveValue('38.8951');

  // The map moves with the keyboard: east a little from the town centre.
  await page.locator('.place-pin-map').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByLabel('Longitude')).not.toHaveValue('-77.0364');

  await page.getByLabel('Latitude').fill('38.9');
  await page.getByLabel('Latitude').press('Tab');
  await page.getByLabel('Longitude').fill('-77.1');
  await page.getByLabel('Longitude').press('Tab');
  await page.getByRole('button', { name: 'Use this spot' }).click();

  const map = page.locator('.garden-map');
  await expect(map).toHaveAttribute('data-latitude', '38.9');
  await expect(map).toHaveAttribute('data-longitude', '-77.1');
  await page.getByRole('button', { name: 'Create property' }).click();
  await expect(page.getByText('Next: set up your new property')).toBeVisible();

  await page.getByRole('link', { name: /Pinned garden/ }).click();
  await openConfiguration(page);
  await expect(
    page.getByText('Pin near Washington, District of Columbia, United States'),
  ).toBeVisible();
  // The pin took the nearby postal code, so the climate was looked up.
  await expect(page.locator('select[name="zone"] option:checked')).toHaveText('Zone 8');
});

test('pins an existing property from its settings', async ({ browser }) => {
  const page = await signedInPage(browser, `pin-later-${Date.now()}@example.com`);
  await page.goto('/gardens');
  await page.getByPlaceholder('Property name').fill('Pin me later');
  await page.getByRole('button', { name: 'Create it without a location' }).click();
  await page.getByRole('button', { name: 'Create property' }).click();
  await page.getByRole('link', { name: /Pin me later/ }).click();
  await openConfiguration(page);

  await page.getByRole('button', { name: "Can't find the address? Pin it on a map" }).click();
  await page.getByLabel('Latitude').fill('10');
  await page.getByLabel('Latitude').press('Tab');
  await page.getByLabel('Longitude').fill('-30');
  await page.getByLabel('Longitude').press('Tab');
  await page.getByRole('button', { name: 'Use this spot' }).click();
  await expect(page.locator('.garden-map')).toBeVisible();
  await saveGarden(page);
  await page.reload();
  await expect(page.getByText('Pin at 10.00000, -30.00000')).toBeVisible();
});
