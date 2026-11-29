import { test, expect } from '@playwright/test';
import { ROUTES, prepareAppUi, seedSignedInUser } from './routes';

test.describe('Avatar settings (Mock Mode)', () => {
  test.beforeEach(async ({ page }) => {
    await prepareAppUi(page);
    await seedSignedInUser(page);
  });

  test('saving and resetting an avatar updates the preview without a reload', async ({ page }) => {
    await page.goto(ROUTES.settingsAvatar);

    const previewSection = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Current avatar' }) });
    const preview = previewSection.getByRole('img');
    await expect(preview).toBeVisible();

    const defaultMarkup = await preview.innerHTML();

    await page.getByRole('button', { name: /Aurora/ }).click();
    await page.getByRole('button', { name: 'Save avatar' }).click();

    await expect(previewSection).toContainText('Seed: aurora');
    await expect.poll(async () => preview.innerHTML()).not.toBe(defaultMarkup);

    await page.getByRole('button', { name: /Default/ }).click();
    await page.getByRole('button', { name: 'Save avatar' }).click();

    await expect(previewSection).toContainText('Seed: current_user');
    await expect.poll(async () => preview.innerHTML()).toBe(defaultMarkup);
  });
});
