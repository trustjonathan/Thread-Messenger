import { expect, test } from '@playwright/test';

const viewports = [
  { name: '360x640', width: 360, height: 640 },
  { name: '390x844', width: 390, height: 844 },
  { name: '1280x720', width: 1280, height: 720 },
];

const schemes = ['light', 'dark'] as const;

async function preparePage(
  page: import('@playwright/test').Page,
  width: number,
  height: number,
  scheme: (typeof schemes)[number],
  signedIn: boolean
) {
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ colorScheme: scheme });
  await page.addInitScript((theme) => {
    localStorage.setItem('thread-theme', theme);
  }, scheme);

  if (signedIn) {
    await page.addInitScript(() => {
      localStorage.setItem(
        'thread_current_user',
        JSON.stringify({
          id: '11111111-1111-1111-1111-111111111111',
          username: 'current_user',
          displayName: 'Current User',
          usernameSet: true,
        })
      );
    });
  }
}

async function expectNoHorizontalOverflow(page: import('@playwright/test').Page) {
  const widths = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(widths.scrollWidth).toBeLessThanOrEqual(widths.clientWidth);
}

test.describe('Forum screenshots', () => {
  test.beforeEach(({ browserName }, testInfo) => {
    test.skip(
      browserName !== 'chromium' || testInfo.project.name !== 'chromium',
      'Forum screenshots are captured once in chromium.'
    );
  });

  for (const viewport of viewports) {
    for (const scheme of schemes) {
      test(`forum preview ${viewport.name} ${scheme}`, async ({ page }) => {
        await preparePage(page, viewport.width, viewport.height, scheme, false);
        await page.goto('/f/development');
        await expect(page.getByRole('heading', { name: 'Development', level: 1 })).toBeVisible();
        await page.waitForTimeout(500);
        await expectNoHorizontalOverflow(page);

        await page.screenshot({
          path: `tests/e2e/screenshots/forum-preview-${viewport.name}-${scheme}.png`,
          fullPage: true,
        });
      });

      test(`forum signed-in ${viewport.name} ${scheme}`, async ({ page }) => {
        await preparePage(page, viewport.width, viewport.height, scheme, true);
        await page.goto('/f/development');
        await expect(page.getByRole('button', { name: 'Forum actions' })).toBeVisible();
        await page.waitForTimeout(700);
        await expectNoHorizontalOverflow(page);

        await page.screenshot({
          path: `tests/e2e/screenshots/forum-signed-in-${viewport.name}-${scheme}.png`,
          fullPage: true,
        });
      });
    }
  }
});
