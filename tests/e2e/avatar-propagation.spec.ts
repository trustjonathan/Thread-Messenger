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

    const previewSection = page.getByRole('heading', { name: 'Current avatar' }).locator('..');
    const preview = page.getByRole('img', { name: 'current_user avatar' }).first();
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
    await page.screenshot({
      path: `tests/e2e/screenshots/avatar-generated-${test.info().project.name.replaceAll(' ', '-').toLowerCase()}.png`,
    });
  });

  test('saving a preset removes an uploaded photo', async ({ page }) => {
    await page.goto(ROUTES.settingsAvatar);

    const preview = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Current avatar' }) })
      .getByRole('img');
    const initialSrc = await preview.getAttribute('src');

    await page.getByLabel('Upload avatar image').setInputFiles(AVATAR_PNG);
    await page.getByRole('button', { name: 'Use photo' }).click();
    await expect.poll(async () => preview.getAttribute('src')).toMatch(/^data:image\/(?:png|jpeg)/);

    await page.getByRole('button', { name: /Default/ }).click();
    await page.getByRole('button', { name: 'Save avatar' }).click();

    await expect.poll(async () => preview.getAttribute('src')).toBe(initialSrc);
    await page.screenshot({
      path: `tests/e2e/screenshots/avatar-preset-restored-${test.info().project.name.replaceAll(' ', '-').toLowerCase()}.png`,
    });
  });

  test('remove photo confirms and restores the generated avatar', async ({ page }) => {
    await page.goto(ROUTES.settingsAvatar);

    await page.getByLabel('Upload avatar image').setInputFiles(AVATAR_PNG);
    await page.getByRole('button', { name: 'Use photo' }).click();
    await expect(page.getByText('Photo updated')).toBeVisible();

    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: 'Remove photo' }).click();

    await expect(page.getByText('Photo removed')).toBeVisible();
    await page.screenshot({
      path: `tests/e2e/screenshots/avatar-photo-removed-${test.info().project.name.replaceAll(' ', '-').toLowerCase()}.png`,
    });
  });
});
