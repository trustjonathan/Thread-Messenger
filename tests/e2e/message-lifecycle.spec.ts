import { test, expect } from '@playwright/test';
import {
  ROUTES,
  SELECTORS,
  prepareAppUi,
  seedSignedInUser,
  waitForChatHistoryReady,
} from './routes';

const ALICE_CONVERSATION = 'conv-1111-2222';
const READ_ONCE_SEED = 'Read-once seed from Alice';

test.describe('Message lifecycle', () => {
  test.beforeEach(async ({ page }) => {
    await prepareAppUi(page);
    await seedSignedInUser(page);
  });

  test('ticks transition sent -> delivered -> read', async ({ page }) => {
    await page.goto(ROUTES.chat(ALICE_CONVERSATION));
    await waitForChatHistoryReady(page);

    const history = SELECTORS.chat.messageHistory(page);
    const body = `Lifecycle ticks ${Date.now()}`;
    await SELECTORS.chat.messageInput(page).fill(body);
    await SELECTORS.chat.sendButton(page).click();

    await expect(history.getByRole('img', { name: 'Sent' }).last()).toBeVisible();

    // A fast peer can read before the test samples the delivered tick, so the
    // intermediate state is allowed to be either Delivered or Read.
    await expect(
      history.getByRole('img', { name: /^(Delivered|Read)$/ }).last()
    ).toBeVisible({ timeout: 8000 });
    await expect(history.getByRole('img', { name: 'Read', exact: true }).last()).toBeVisible({
      timeout: 8000,
    });
  });

  test('edit updates the sent message and adds an Edited label', async ({ page }) => {
    await page.goto(ROUTES.chat(ALICE_CONVERSATION));
    await waitForChatHistoryReady(page);

    const history = SELECTORS.chat.messageHistory(page);
    const body = `Edit me ${Date.now()}`;
    const editedBody = `${body} (edited)`;
    await SELECTORS.chat.messageInput(page).fill(body);
    await SELECTORS.chat.sendButton(page).click();
    await expect(history.getByText(body, { exact: true })).toBeVisible();

    await SELECTORS.chat.messageActionsFor(page, body).click();
    await expect(SELECTORS.chat.messageActionsRow(page)).toBeVisible();
    await SELECTORS.chat.editMenuItem(page).click();
    await SELECTORS.chat.editInput(page).fill(editedBody);
    await SELECTORS.chat.saveEditButton(page).click();

    await expect(history.getByText(editedBody, { exact: true })).toBeVisible();
    await expect(SELECTORS.chat.editedLabel(page).last()).toBeVisible();
  });

  test('delete removes the message for the sender', async ({ page }) => {
    await page.goto(ROUTES.chat(ALICE_CONVERSATION));
    await waitForChatHistoryReady(page);

    const history = SELECTORS.chat.messageHistory(page);
    const body = `Delete me ${Date.now()}`;
    await SELECTORS.chat.messageInput(page).fill(body);
    await SELECTORS.chat.sendButton(page).click();
    await expect(history.getByText(body, { exact: true })).toBeVisible();

    await SELECTORS.chat.messageActionsFor(page, body).click();
    await expect(SELECTORS.chat.messageActionsRow(page)).toBeVisible();
    await SELECTORS.chat.deleteMenuItem(page).click();
    await SELECTORS.chat.confirmDeleteButton(page).click();

    await expect(history.getByText(body, { exact: true })).toHaveCount(0);
  });

  test('copy shows inline feedback and copies the message', async ({ page }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto(ROUTES.chat(ALICE_CONVERSATION));
    await waitForChatHistoryReady(page);

    const history = SELECTORS.chat.messageHistory(page);
    const body = `Copy me ${Date.now()}`;
    await SELECTORS.chat.messageInput(page).fill(body);
    await SELECTORS.chat.sendButton(page).click();
    await expect(history.getByText(body, { exact: true })).toBeVisible();

    await SELECTORS.chat.messageActionsFor(page, body).click();
    await SELECTORS.chat.copyMenuItem(page).click();
    await expect(SELECTORS.chat.copiedLabel(page)).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(body);

    // Clicking the bubble again closes the inline row.
    await SELECTORS.chat.messageActionsFor(page, body).click();
    await expect(SELECTORS.chat.messageActionsRow(page)).toHaveCount(0);
  });

  test('read-once messages disappear after leaving the chat', async ({ page }) => {
    await page.goto(ROUTES.chat(ALICE_CONVERSATION));
    await waitForChatHistoryReady(page);

    const history = SELECTORS.chat.messageHistory(page);
    await expect(history.getByText(READ_ONCE_SEED, { exact: true })).toBeVisible();
    await expect(SELECTORS.chat.readOnceBadge(page).first()).toBeVisible();

    // In-app navigation lets ChatPane's cleanup consume the message. Compact
    // viewports hide the sidebar in a chat, so use the header back button;
    // desktop keeps the sidebar visible and can switch straight to Bob.
    const backButton = SELECTORS.chat.backButton(page);
    if (await backButton.isVisible()) {
      await backButton.click();
      await expect(SELECTORS.chatList.list(page)).toBeVisible();
    } else {
      await SELECTORS.chatList.conversationItem(page, /Bob/).click();
      await waitForChatHistoryReady(page);
    }
    await SELECTORS.chatList.conversationItem(page, /Alice/).click();
    await waitForChatHistoryReady(page);

    await expect(
      SELECTORS.chat.messageHistory(page).getByText(READ_ONCE_SEED, { exact: true })
    ).toHaveCount(0, { timeout: 8000 });
  });

  test('read-once toggle is available in a direct chat', async ({ page }) => {
    await page.goto(ROUTES.chat(ALICE_CONVERSATION));
    await waitForChatHistoryReady(page);

    const toggle = SELECTORS.chat.readOnceToggle(page);
    await expect(toggle).toBeVisible();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');

    const body = `Burn after reading ${Date.now()}`;
    await SELECTORS.chat.messageInput(page).fill(body);
    await SELECTORS.chat.sendButton(page).click();

    await expect(SELECTORS.chat.messageHistory(page).getByText(body, { exact: true })).toBeVisible();
    await expect(SELECTORS.chat.readOnceBadge(page).last()).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  });
});
