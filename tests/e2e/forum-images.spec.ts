import { expect, test, type Page } from '@playwright/test';
import { ROUTES, SELECTORS } from './routes';

const CURRENT_USER_ID = '11111111-1111-1111-1111-111111111111';
const PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8AAAwAB/AL+g0O2AAAAAElFTkSuQmCC',
  'base64'
);
const PNG_FILE = {
  name: 'pixel.png',
  mimeType: 'image/png',
  buffer: PNG_BUFFER,
};

async function signInAsMockMember(page: Page) {
  await page.addInitScript((id) => {
    localStorage.setItem(
      'thread_current_user',
      JSON.stringify({
        id,
        username: 'current_user',
        displayName: 'Current User',
        usernameSet: true,
      })
    );
  }, CURRENT_USER_ID);
}

test.describe('Forum image uploads', () => {
  test.beforeEach(({ browserName }, testInfo) => {
    test.skip(
      browserName !== 'chromium' || testInfo.project.name !== 'chromium',
      'Image upload checks run once in chromium.'
    );
  });

  test('attaches an uploaded image to a new post', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await signInAsMockMember(page);
    await page.goto(ROUTES.forum('development'));

    await SELECTORS.forum.postTitle(page).fill('Post with an image');
    await SELECTORS.forum.postBody(page).fill('The attachment should render.');
    await page.getByLabel('Attach image').setInputFiles(PNG_FILE);
    await expect(page.getByRole('dialog', { name: 'Forum image preview' })).toBeVisible();
    await page
      .getByRole('dialog', { name: 'Forum image preview' })
      .getByRole('button', { name: 'Attach image', exact: true })
      .click();
    await expect(page.getByRole('group', { name: 'Selected forum image' })).toBeVisible();

    await SELECTORS.forum.postSubmit(page).click();

    const post = SELECTORS.forum.postsRegion(page)
      .locator('article')
      .filter({ has: page.getByRole('heading', { name: 'Post with an image' }) });
    const attachment = post.locator('img[alt="Image in Post with an image"]');
    await expect(attachment).toBeVisible();
    expect(await attachment.getAttribute('src')).toMatch(/^data:image\/png/);
    await page.screenshot({ path: 'tests/e2e/screenshots/forum-uploaded-attachment.png' });
  });

  test('attaches an uploaded image to a comment', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await signInAsMockMember(page);
    await page.goto(ROUTES.forum('development'));

    const post = SELECTORS.forum.postsRegion(page)
      .locator('article')
      .filter({ has: page.getByRole('heading', { name: 'My first post' }) });
    await post.getByRole('button', { name: /Comments/ }).click();
    const commentInput = page.getByRole('textbox', { name: 'Write a comment' });
    await commentInput.fill('Reply with an image');
    await page.getByLabel('Attach image to comment').setInputFiles(PNG_FILE);
    await post.getByRole('dialog', { name: 'Forum image preview' }).getByRole('button', { name: 'Attach image' }).click();
    await post.getByRole('button', { name: 'Reply' }).click();

    const attachment = post.locator('img[alt*="Reply with an image"]');
    await expect(attachment).toHaveCount(0);
    const commentAttachment = post.locator('img[alt*="comment"]');
    await expect(commentAttachment).toBeVisible();
    expect(await commentAttachment.getAttribute('src')).toMatch(/^data:image\/png/);
  });

  test('uploads a moderator banner and renders it on the forum', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await signInAsMockMember(page);
    await page.goto(ROUTES.forum('development'));

    await page.getByRole('button', { name: 'Forum actions' }).click();
    await expect(page.getByRole('menuitem', { name: 'Upload banner' })).toBeVisible();
    await page.getByLabel('Upload forum banner').setInputFiles(PNG_FILE);
    await expect(page.getByRole('status').getByText('Forum banner updated.')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Forum actions' }).click();
    await expect(page.getByRole('menuitem', { name: 'Replace banner' })).toBeVisible();

    const banner = page.locator('header img[src^="data:image/png"]');
    await expect(banner).toBeVisible();
    await page.screenshot({ path: 'tests/e2e/screenshots/forum-uploaded-banner.png' });
  });

  test('uploads an avatar photo and shows it on the avatar page', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await signInAsMockMember(page);
    await page.goto(ROUTES.settingsAvatar);

    await page.getByLabel('Upload avatar image').setInputFiles(PNG_FILE);
    await page.getByRole('button', { name: 'Use photo' }).click();
    await expect(page.getByRole('status').getByText('Photo updated')).toBeVisible();

    const avatar = page.locator('img[aria-label="current_user avatar"]');
    await expect(avatar).toHaveAttribute('src', /^data:image\/(?:png|jpeg)/);
    await page.screenshot({ path: 'tests/e2e/screenshots/avatar-uploaded-photo.png' });
  });
});
