import { expect, test } from '@playwright/test';

for (const width of [320, 390, 1440]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`warranty-only product information ${width}px ${colorScheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 850 });
      await page.emulateMedia({ colorScheme });
      await page.goto('/produits/smartphone-demo');
      // Streamed Next.js responses can briefly contain a hidden duplicate before hydration.
      const details = page.locator('.product-information:visible:has(> details)');
      await expect(details).toHaveCount(1);
      await expect(details).not.toContainText(/retour/i);
      await expect(details.locator('summary', { hasText: /^Garantie$/ })).toBeVisible();
      await expect(page.locator('a[href="/retours"]')).toHaveCount(0);
      await page.locator('.purchase-reassurance:visible a[href="/garantie"]').click();
      await expect(page.getByRole('heading', { name: 'Garantie', exact: true })).toBeVisible();
      await expect(page.locator('.info-page')).not.toContainText(/retour/i);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      await page.goto('/contact');
      await expect(page.locator('.contact-options a[href="/garantie"]')).toBeVisible();
      await expect(page.locator('a[href="/retours"]')).toHaveCount(0);
    });
  }
}

test('old return-policy URL redirects to warranty without retaining the old content', async ({
  page
}) => {
  await page.goto('/retours');
  await expect(page).toHaveURL(/\/garantie$/);
  await expect(page.getByRole('heading', { name: 'Garantie', exact: true })).toBeVisible();
});
