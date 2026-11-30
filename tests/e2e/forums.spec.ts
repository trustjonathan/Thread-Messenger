import { expect, test, type Page } from '@playwright/test';
import { ROUTES, SELECTORS } from './routes';

const CURRENT_USER_ID = '11111111-1111-1111-1111-111111111111';
const PENDING_FORUM_KEY = 'thread_pending_forum';

async function signInAsMockMember(page: Page, usernameSet = true) {
  await page.addInitScript(
    ({ id, usernameSet: ready }) => {
      localStorage.setItem(
        'thread_current_user',
        JSON.stringify({
          id,
          username: 'current_user',
          displayName: 'Current User',
          usernameSet: ready,
        })
      );
    },
    { id: CURRENT_USER_ID, usernameSet }
  );
}

async function stubClipboard(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, '__copiedText', {
      value: '',
      writable: true,
      configurable: true,
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          (window as unknown as { __copiedText: string }).__copiedText = text;
        },
      },
    });
  });
}

test.describe('Forums UI', () => {
  test('forums are discoverable from public and signed-in navigation', async ({ page }) => {
    await page.goto(ROUTES.landing);

    const widths = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(widths.scrollWidth).toBeLessThanOrEqual(widths.clientWidth);
    await expect(SELECTORS.forums.publicNavLink(page)).toBeVisible();
    await SELECTORS.forums.publicNavLink(page).click();
    await expect(page).toHaveURL(/\/forums$/);
    await expect(SELECTORS.forums.heading(page)).toBeVisible();

    await signInAsMockMember(page);
    await page.goto(ROUTES.chatList);
    await SELECTORS.chatList.menuButton(page).click();
    await SELECTORS.forums.sidebarMenuItem(page).click();
    await expect(page).toHaveURL(/\/forums$/);
    await expect(SELECTORS.forums.heading(page)).toBeVisible();
  });

  test('back arrow returns signed-in users from forums to chats', async ({ page }) => {
    await signInAsMockMember(page);

    await page.goto(ROUTES.forum('development'));
    await expect(SELECTORS.forums.backToChats(page)).toBeVisible();
    const widths = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(widths.scrollWidth).toBeLessThanOrEqual(widths.clientWidth);
    await SELECTORS.forums.backToChats(page).click();
    await expect(page).toHaveURL(/\/chats$/);

    await page.goto(ROUTES.forums);
    await expect(SELECTORS.forums.backToChats(page)).toBeVisible();
    await SELECTORS.forums.backToChats(page).click();
    await expect(page).toHaveURL(/\/chats$/);
  });

  test('logged-out preview shows only public forum fields and hands off to sign-in', async ({ page }) => {
    await page.goto(ROUTES.forum('development'));

    await expect(SELECTORS.forum.heading(page, 'Development')).toBeVisible();
    await expect(page.getByText('/development', { exact: true })).toBeVisible();
    await expect(page.getByText('Build and ship ideas together.')).toBeVisible();
    await expect(page.getByText('2 members', { exact: true })).toBeVisible();
    await expect(SELECTORS.forum.signInToJoin(page)).toBeVisible();

    await expect(page.getByRole('button', { name: 'Join forum' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Posts' })).toHaveCount(0);
    await expect(page.getByText('My first post')).toHaveCount(0);

    await SELECTORS.forum.signInToJoin(page).click();
    await expect(SELECTORS.forum.heading(page, 'Development')).toBeVisible();
    await SELECTORS.forum.actionsMenu(page).click();
    await expect(SELECTORS.forum.leaveButton(page)).toBeVisible();
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key), PENDING_FORUM_KEY))
      .toBeNull();
  });

  test('unknown, archived-looking, and malformed slugs share one unavailable page', async ({ page }) => {
    for (const slug of ['missing-forum', 'archived-forum', '%24%24%24']) {
      await page.goto(ROUTES.forum(slug));

      await expect(SELECTORS.forum.unavailable(page)).toBeVisible();
      await expect(SELECTORS.forum.browseForums(page)).toBeVisible();
      await expect(page.getByText('This forum cannot be shown right now.')).toBeVisible();
      await expect(page.getByText(slug, { exact: true })).toHaveCount(0);
    }
  });

  test('members can post, comment, share, and report without analytics calls', async ({ page }) => {
    await stubClipboard(page);
    await signInAsMockMember(page);

    const trackingRequests: string[] = [];
    page.on('request', (request) => {
      if (/analytics|gtag|plausible|posthog/i.test(request.url())) {
        trackingRequests.push(request.url());
      }
    });

    await page.goto(ROUTES.forum('development'));

    await expect(SELECTORS.forum.heading(page, 'Development')).toBeVisible();
    await SELECTORS.forum.actionsMenu(page).click();
    await expect(SELECTORS.forum.leaveButton(page)).toBeVisible();

    await SELECTORS.forum.leaveButton(page).click();
    await SELECTORS.forum.actionsMenu(page).click();
    await expect(SELECTORS.forum.joinButton(page)).toBeVisible();
    await expect(page.getByText('You left the forum.')).toBeVisible();
    await SELECTORS.forum.joinButton(page).click();

    await SELECTORS.forum.actionsMenu(page).click();
    await expect(SELECTORS.forum.leaveButton(page)).toBeVisible();
    await page.keyboard.press('Escape');

    // Compact viewports keep the composer behind a tab; desktop shows it inline.
    const createTab = SELECTORS.forum.createTab(page);
    if (await createTab.isVisible()) await createTab.click();

    await SELECTORS.forum.postTitle(page).fill('Forum UI update');
    await SELECTORS.forum.postBody(page).fill('Checking the signed-in flow.');
    await SELECTORS.forum.postSubmit(page).click();

    const post = SELECTORS.forum.postsRegion(page).locator('article').filter({
      has: page.getByRole('heading', { name: 'Forum UI update' }),
    });
    await expect(post).toBeVisible();

    await post.getByRole('button', { name: /Comments \(0\)/ }).click();
    await post.getByRole('textbox', { name: 'Write a comment' }).fill('Looks good.');
    await post.getByRole('button', { name: 'Reply' }).click();
    await expect(post.getByText('Looks good.')).toBeVisible();

    await SELECTORS.forum.actionsMenu(page).click();
    await SELECTORS.forum.shareButton(page).click();
    const copied = await page.evaluate(
      () => (window as unknown as { __copiedText: string }).__copiedText
    );
    const currentUrl = await page.evaluate(() => window.location.href);
    expect(copied).toBe(`Join the Development forum on Thread: ${currentUrl}`);

    const alicePost = SELECTORS.forum.postsRegion(page).locator('article').filter({
      has: page.getByRole('heading', { name: 'Welcome' }),
    });
    await alicePost.getByRole('button', { name: 'Report' }).click();
    await page.getByRole('textbox', { name: 'What should moderators know?' }).fill('Please review this.');
    await page.getByRole('button', { name: 'Submit report' }).click();
    await expect(page.getByText('Thanks. Your report was submitted.')).toBeVisible();
    expect(trackingRequests).toEqual([]);
  });

  test('username onboarding returns to the forum slug after sign-up', async ({ page }) => {
    await signInAsMockMember(page, false);
    await page.goto(ROUTES.forum('development'));

    await expect(page).toHaveURL(/\/choose-username$/);
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key), PENDING_FORUM_KEY))
      .not.toBeNull();

    await SELECTORS.chooseUsername.usernameInput(page).fill('forumuser');
    await SELECTORS.chooseUsername.claimButton(page).click();

    await expect(page).toHaveURL(/\/f\/development$/);
    await expect(SELECTORS.forum.heading(page, 'Development')).toBeVisible();
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key), PENDING_FORUM_KEY))
      .toBeNull();
  });
});
