import { test, expect } from '@playwright/test';
import {
  applyPlantSearch,
  createSizedBed,
  inviteViewer,
  newUser,
  openOverview,
  saveLayout,
  confirmFixtureAddress,
} from './planner-helpers';

test('Bed View marks show whole names that fit and grow with zoom, no bed size caption', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  const owner = await newUser(browser, `bed-labels-owner-${stamp}@example.com`);
  const viewer = await newUser(browser, `bed-labels-viewer-${stamp}@example.com`);

  await owner.goto('/gardens');
  await owner.getByPlaceholder('Property name').fill('Quiet bed');
  await confirmFixtureAddress(owner);
  await owner.getByRole('button', { name: 'Create property' }).click();
  await owner.getByRole('link', { name: /Quiet bed/ }).click();
  await openOverview(owner);
  await createSizedBed(owner, 'North');
  await createSizedBed(owner, 'South');
  await saveLayout(owner);

  await owner.getByRole('button', { name: 'Open bed South' }).click();
  await expect(owner.getByLabel('Bed plan')).not.toContainText('Bed ·');
  await expect(owner.getByLabel('Bed plan')).not.toContainText('ft');
  await owner.getByRole('link', { name: 'Back to overview' }).click();

  await owner.getByRole('button', { name: 'Open bed North' }).click();
  await expect(owner.getByLabel('Bed plan')).not.toContainText('Bed ·');
  await owner.getByRole('button', { name: 'Direct seed' }).click();
  await applyPlantSearch(owner, 'Basil (Genovese)');
  const bed = owner.locator('[data-bed-name="North"]');
  const arm = owner.getByRole('button', { name: 'Place Basil (Genovese)' });
  await expect(arm).toBeVisible();
  const bedBox = await bed.boundingBox();
  expect(bedBox).toBeTruthy();
  await arm.dragTo(bed, {
    targetPosition: { x: Math.round(bedBox!.width * 0.3), y: Math.round(bedBox!.height * 0.5) },
  });
  await expect(owner.getByRole('img', { name: 'Basil (Genovese)' })).toHaveCount(1);
  await arm.dragTo(bed, {
    targetPosition: { x: Math.round(bedBox!.width * 0.7), y: Math.round(bedBox!.height * 0.5) },
  });
  await expect(owner.getByRole('img', { name: 'Basil (Genovese)' })).toHaveCount(2);
  const labels = owner.getByLabel('Bed plan').locator('.layout-plant-label');
  await expect(labels).toHaveCount(2);
  // The whole common name, never a cut prefix ("Bas"), and inside its mark (#296).
  await expect(labels.first()).toHaveText('Basil');
  const circle = owner.getByRole('img', { name: 'Basil (Genovese)' }).first().locator('circle');
  const labelBox = await labels.first().boundingBox();
  const circleBox = await circle.boundingBox();
  expect(labelBox && circleBox).toBeTruthy();
  expect(labelBox!.width).toBeLessThanOrEqual(circleBox!.width);
  await owner.getByRole('button', { name: 'Zoom in' }).click();
  await expect
    .poll(async () => (await labels.first().boundingBox())?.width ?? 0)
    .toBeGreaterThan(labelBox!.width);
  await owner.getByRole('button', { name: 'Zoom out' }).click();

  const first = owner.getByRole('img', { name: 'Basil (Genovese)' }).first();
  const box = await first.boundingBox();
  expect(box).toBeTruthy();
  await owner.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await expect(owner.getByRole('status').filter({ hasText: 'Basil (Genovese)' })).toBeVisible();

  const planBox = await owner.getByLabel('Bed plan').boundingBox();
  expect(planBox).toBeTruthy();
  // Bottom-left ground: the top edge can sit under the sticky toolbar once the page scrolls.
  await owner.mouse.click(planBox!.x + 8, planBox!.y + planBox!.height - 8);
  await expect(owner.getByRole('status').filter({ hasText: 'Basil (Genovese)' })).toHaveCount(0);

  await saveLayout(owner);
  await inviteViewer(owner, `bed-labels-viewer-${stamp}@example.com`);
  await viewer.goto('/gardens');
  await viewer.getByRole('link', { name: /Quiet bed/ }).click();
  await openOverview(viewer);
  await viewer.getByRole('button', { name: 'Open bed North' }).click();
  await expect(viewer.getByRole('img', { name: 'Basil (Genovese)' })).toHaveCount(2);
  const mark = viewer.getByRole('img', { name: 'Basil (Genovese)' }).first();
  const markBox = await mark.boundingBox();
  expect(markBox).toBeTruthy();
  await viewer.mouse.move(markBox!.x + markBox!.width / 2, markBox!.y + markBox!.height / 2);
  await viewer.mouse.down();
  await viewer.mouse.move(markBox!.x + markBox!.width / 2 + 40, markBox!.y + markBox!.height / 2, {
    steps: 6,
  });
  await viewer.mouse.up();
  // A viewer's drag changes nothing, so there is nothing to save or undo.
  await expect(viewer.getByRole('button', { name: 'Undo' })).toHaveCount(0);
  await expect(viewer.getByText('Saving…')).toHaveCount(0);
});
