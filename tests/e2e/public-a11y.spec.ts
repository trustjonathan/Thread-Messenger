import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '@playwright/test';

const publicRoutes = [
  '/',
  '/whats-new',
  '/credits',
  '/help',
  '/privacy',
  '/terms',
  '/contact',
  '/forums',
  '/f/development',
];

async function expectNoViolations(page: import('@playwright/test').Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();

  expect(
    results.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      targets: violation.nodes.map((node) => node.target),
    }))
  ).toEqual([]);
}

test.describe('Public site accessibility', () => {
  for (const route of publicRoutes) {
    test(`${route} has no WCAG 2.1 AA violations`, async ({ page }) => {
      // The reveal animation starts at opacity 0; reduced motion makes the
      // final colors stable so axe measures the settled page.
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(route);
      await expect(page.locator('main#main-content')).toBeVisible();
      await expectNoViolations(page);
    });
  }

  test('landing page has no WCAG 2.1 AA violations in dark mode', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(page.locator('main#main-content')).toBeVisible();
    await expectNoViolations(page);
  });
});
