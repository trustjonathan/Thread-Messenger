import { expect, test, type Page } from '@playwright/test';
import { ROUTES, SELECTORS } from './routes';

const CURRENT_USER_ID = '11111111-1111-1111-1111-111111111111';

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

function tab(page: Page, name: 'Posts' | 'Create') {
  return page.getByRole('tab', { name });
}

test.describe('Forum redesign', () => {
  test('desktop has a banner, sticky composer column, and independent feed', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await signInAsMockMember(page);
    await page.goto(ROUTES.forum('development'));

    await expect(SELECTORS.forum.heading(page, 'Development')).toBeVisible();
    await expect(SELECTORS.forum.postTitle(page)).toBeVisible();

    const banner = await page.locator('header').boundingBox();
    expect(banner).not.toBeNull();
    expect(banner!.height).toBeGreaterThanOrEqual(156);
    expect(banner!.height).toBeLessThanOrEqual(164);
    expect(banner!.width).toBeGreaterThan(1100);

    const region = SELECTORS.forum.postsRegion(page);
    const layout = await region.evaluate((element) => {
      const grid = element.parentElement?.parentElement;
      const aside = grid?.querySelector('aside');
      return {
        columns: grid ? getComputedStyle(grid).gridTemplateColumns : '',
        sticky: aside ? getComputedStyle(aside).position : '',
        overflow: getComputedStyle(element).overflowY,
      };
    });

    expect(layout.columns.split(' ')).toHaveLength(2);
    expect(parseFloat(layout.columns.split(' ')[0])).toBeGreaterThanOrEqual(340);
    expect(parseFloat(layout.columns.split(' ')[0])).toBeLessThanOrEqual(380);
    expect(layout.sticky).toBe('sticky');
    expect(layout.overflow).toBe('auto');
    await expect(page.getByRole('tablist')).toHaveCount(0);
  });

  test('phone tabs are keyboard accessible and hide for non-members', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signInAsMockMember(page);
    await page.goto(ROUTES.forum('development'));

    const tablist = page.getByRole('tablist', { name: 'Forum views' });
    await expect(tablist).toBeVisible();
    await expect(tab(page, 'Posts')).toHaveAttribute('aria-selected', 'true');

    const box = await tablist.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBe(44);
    expect(box!.y).toBeGreaterThan(844 - 150);
    expect(box!.y + box!.height).toBeLessThanOrEqual(844 - 64);

    await page.screenshot({
      path: 'tests/e2e/screenshots/forum-mobile-tabs-fixed.png',
    });

    await tab(page, 'Posts').focus();
    await page.keyboard.press('ArrowRight');
    await expect(tab(page, 'Create')).toHaveAttribute('aria-selected', 'true');
    await expect(SELECTORS.forum.postTitle(page)).toBeVisible();

    await SELECTORS.forum.actionsMenu(page).click();
    await SELECTORS.forum.leaveButton(page).click();
    await expect(tablist).toHaveCount(0);
    await SELECTORS.forum.actionsMenu(page).click();
    await expect(SELECTORS.forum.joinButton(page)).toBeVisible();
  });

  test('phone draft survives toggling and a new post returns to the feed', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signInAsMockMember(page);
    await page.goto(ROUTES.forum('development'));

    await tab(page, 'Create').click();
    await SELECTORS.forum.postTitle(page).fill('Mobile draft title');
    await SELECTORS.forum.postBody(page).fill('Mobile draft body');

    await tab(page, 'Posts').click();
    await expect(SELECTORS.forum.postTitle(page)).toHaveCount(0);
    await tab(page, 'Create').click();
    await expect(SELECTORS.forum.postTitle(page)).toHaveValue('Mobile draft title');
    await expect(SELECTORS.forum.postBody(page)).toHaveValue('Mobile draft body');

    await SELECTORS.forum.postSubmit(page).click();
    await expect(tab(page, 'Posts')).toHaveAttribute('aria-selected', 'true');
    const newPost = SELECTORS.forum.postsRegion(page)
      .locator('article')
      .filter({ has: page.getByRole('heading', { name: 'Mobile draft title' }) });
    await expect(newPost).toBeVisible();
    await expect
      .poll(() =>
        newPost.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return rect.top >= 0 && rect.bottom <= window.innerHeight;
        })
      )
      .toBe(true);
  });

  test('posts render author fields and share has no permanent message box', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await stubClipboard(page);
    await signInAsMockMember(page);
    await page.goto(ROUTES.forum('development'));

    const alicePost = SELECTORS.forum.postsRegion(page)
      .locator('article')
      .filter({ has: page.getByRole('heading', { name: 'Welcome' }) });
    await expect(alicePost.getByText('Alice Smith')).toBeVisible();
    await expect(alicePost.getByText('@alice')).toBeVisible();
    await expect(
      alicePost.getByRole('img', { name: 'Alice Smith avatar' })
    ).toBeVisible();
    expect(await page.getByText('Thread member', { exact: true }).count()).toBe(0);

    const shareMessage = page.getByText(
      /Join the Development forum on Thread:/,
      { exact: false }
    );
    await expect(shareMessage).toHaveCount(0);

    await SELECTORS.forum.actionsMenu(page).click();
    await SELECTORS.forum.shareButton(page).click();
    await expect(page.getByRole('status').getByText('Copied', { exact: true })).toBeVisible();
    await expect(shareMessage).toHaveCount(0);
    const copied = await page.evaluate(
      () => (window as unknown as { __copiedText: string }).__copiedText
    );
    expect(copied).toMatch(/^Join the Development forum on Thread: http/);
  });
});
