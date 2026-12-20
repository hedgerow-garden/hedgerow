import { test, expect } from '@playwright/test';
import {
  createSizedBed,
  newUser,
  openOverview,
  saveLayout,
  uniqueEmail,
  confirmFixtureAddress,
  openAdd,
} from './planner-helpers';

test('place marker, Open bed keyboard, click vs drag, Bed/Walkway labels', async ({ browser }) => {
  test.setTimeout(120_000);
  const owner = await newUser(browser, uniqueEmail('ui-place'));
  await owner.goto('/gardens');
  await owner.getByPlaceholder('Property name').fill('Marker garden');
  await confirmFixtureAddress(owner);
  await owner.getByRole('button', { name: 'Create property' }).click();
  await owner.getByRole('link', { name: /Marker garden/ }).click();
  await openOverview(owner);
  await expect(owner.getByLabel('You are here')).toContainText('Garden Overview');
  await createSizedBed(owner, 'North');
  await openAdd(owner, 'Add walkway');
  await owner.getByPlaceholder('Walkway name').fill('Path');
  await owner.locator('input[name="newWalkwayLength"]').fill('4');
  await owner.locator('input[name="newWalkwayWidth"]').fill('2');
  await owner.getByRole('button', { name: 'Create walkway' }).click();
  await saveLayout(owner);

  const plan = owner.getByLabel('Garden plan');
  await expect(plan).toContainText('Bed · North');
  await expect(plan).toContainText('Walkway · Path');
  await expect(owner.locator('[data-kind="bed"]')).toBeVisible();
  await expect(owner.locator('[data-kind="walkway"]')).toBeVisible();

  await owner.getByRole('button', { name: 'Open bed North' }).focus();
  await owner.keyboard.press('Enter');
  await expect(owner.getByRole('heading', { name: 'Bed View' })).toBeVisible();
  await expect(owner.locator('nav[aria-label="Garden"] .nav-bed')).toHaveText('North');
  await expect(owner.getByLabel('You are here')).toContainText('North');
  await expect(owner.getByLabel('Bed plan')).not.toContainText('Bed ·');
  await owner.getByRole('link', { name: 'Back to overview' }).click();

  await owner.locator('[data-bed-name="North"]').click({ position: { x: 4, y: 4 } });
  await expect(owner.getByRole('heading', { name: 'Garden Overview' })).toBeVisible();
  await expect(owner.locator('input[name="originX"]')).toBeVisible();

  const bed = owner.locator('[data-bed-name="North"]');
  const box = await bed.boundingBox();
  if (box) {
    await owner.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await owner.mouse.down();
    await owner.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2, { steps: 8 });
    await owner.mouse.up();
  }
  await expect(owner.getByRole('heading', { name: 'Garden Overview' })).toBeVisible();
  await expect(owner.getByRole('button', { name: 'Undo' })).toBeEnabled();

  await owner.setViewportSize({ width: 390, height: 844 });
  await expect(owner.getByRole('button', { name: 'Open bed North' })).toBeVisible();
  await owner.getByRole('button', { name: 'Open bed North' }).click();
  await expect(owner.getByRole('link', { name: 'Back to overview' })).toBeVisible();
});
