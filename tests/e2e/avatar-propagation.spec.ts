import { test, expect } from '@playwright/test';
import { ROUTES, prepareAppUi, seedSignedInUser } from './routes';

const AVATAR_PNG = {
  name: 'avatar.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8AAAwAB/AL+g0O2AAAAAElFTkSuQmCC',
    'base64'
  ),
};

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

  test('saving a preset removes an uploaded photo', async ({ page }) => {
    await page.goto(ROUTES.settingsAvatar);

    const preview = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Current avatar' }) })
      .getByRole('img');
    const initialSrc = await preview.getAttribute('src');

    await page.getByLabel('Upload avatar image').setInputFiles(AVATAR_PNG);
    await expect.poll(async () => preview.getAttribute('src')).toMatch(/^data:image\/png/);

    await page.getByRole('button', { name: /Default/ }).click();
    await page.getByRole('button', { name: 'Save avatar' }).click();

    await expect.poll(async () => preview.getAttribute('src')).toBe(initialSrc);
  });
});
