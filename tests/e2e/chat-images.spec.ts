import { expect, test, type Page } from '@playwright/test';
import {
  ROUTES,
  SELECTORS,
  prepareAppUi,
  seedSignedInUser,
  waitForChatHistoryReady,
} from './routes';

const ALICE_CONVERSATION = 'conv-1111-2222';
const PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8AAAwAB/AL+g0O2AAAAAElFTkSuQmCC',
  'base64'
);
const PNG_FILE = {
  name: 'chat-pixel.png',
  mimeType: 'image/png',
  buffer: PNG_BUFFER,
};

async function openChat(page: Page) {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(ROUTES.chat(ALICE_CONVERSATION));
  await waitForChatHistoryReady(page);
}

async function attachImage(page: Page) {
  await SELECTORS.chat.attachImageInput(page).setInputFiles(PNG_FILE);
  await expect(SELECTORS.chat.attachedImageChip(page)).toBeVisible();
  await expect(SELECTORS.chat.attachedImagePreview(page)).toBeVisible();
}

test.describe('Chat image attachments', () => {
  test.beforeEach(async ({ page, browserName }, testInfo) => {
    test.skip(
      browserName !== 'chromium' || testInfo.project.name !== 'chromium',
      'Image upload checks run once in chromium.'
    );
    await prepareAppUi(page);
    await seedSignedInUser(page);
  });

  test('attaches a photo, removes it, and sends a text message', async ({ page }) => {
    await openChat(page);
    await attachImage(page);

    await SELECTORS.chat.removeAttachedImageButton(page).click();
    await expect(SELECTORS.chat.attachedImageChip(page)).toHaveCount(0);

    const body = `Text after removing image ${Date.now()}`;
    await SELECTORS.chat.messageInput(page).fill(body);
    await SELECTORS.chat.sendButton(page).click();
    await expect(SELECTORS.chat.messageHistory(page).getByText(body, { exact: true })).toBeVisible();
  });

  test('sends an image-only message without showing the body placeholder', async ({ page }) => {
    await openChat(page);
    await attachImage(page);

    await expect(SELECTORS.chat.sendButton(page)).toBeEnabled();
    await SELECTORS.chat.sendButton(page).click();
    await expect(SELECTORS.chat.attachedImageChip(page)).toHaveCount(0);

    const image = SELECTORS.chat.sentChatImage(page);
    await expect(image).toBeVisible();
    expect(await image.getAttribute('src')).toMatch(/^data:image\/png/);
    await expect(
      SELECTORS.chat.messageHistory(page).getByText('Image', { exact: true })
    ).toHaveCount(0);
    await page.screenshot({ path: 'tests/e2e/screenshots/chat-uploaded-image.png' });
  });

  test('sends an uploaded image together with typed text', async ({ page }) => {
    await openChat(page);
    await attachImage(page);

    const body = `Photo with text ${Date.now()}`;
    await SELECTORS.chat.messageInput(page).fill(body);
    await SELECTORS.chat.sendButton(page).click();

    await expect(SELECTORS.chat.messageHistory(page).getByText(body, { exact: true })).toBeVisible();
    const image = SELECTORS.chat.messageHistory(page).getByRole('img', {
      name: `Image attached to ${body}`,
    });
    await expect(image).toBeVisible();
    expect(await image.getAttribute('src')).toMatch(/^data:image\/png/);
  });
});
