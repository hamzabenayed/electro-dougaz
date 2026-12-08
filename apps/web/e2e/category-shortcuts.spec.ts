import { expect, test } from '@playwright/test';

for (const width of [320, 390, 430, 768, 1440]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`category shortcuts fit ${width}px ${colorScheme}`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 850 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.goto('/');
      const section = page.getByRole('region', { name: 'Achetez par catégorie' });
      const cards = section.locator('.category-card');
      await expect(cards).toHaveCount(5);
      const search = await page.locator('.store-search:visible').boundingBox();
      const header = await page.locator('.site-header').boundingBox();
      const box = await section.boundingBox();
      const hero = await page.locator('.hero-section').boundingBox();
      expect(box!.y).toBeGreaterThanOrEqual(search!.y + search!.height);
      expect(box!.y).toBeCloseTo(header!.y + header!.height, 0);
      expect(box!.y + box!.height).toBeLessThanOrEqual(hero!.y);
      for (const card of await cards.all()) {
        const bounds = await card.boundingBox();
        expect(bounds!.width).toBeGreaterThanOrEqual(44);
        expect(bounds!.height).toBeGreaterThanOrEqual(44);
        expect(bounds!.x).toBeGreaterThanOrEqual(0);
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
        expect(
          await card.locator('strong').evaluate((element) => {
            const style = getComputedStyle(element);
            return style.whiteSpace !== 'nowrap' && element.scrollWidth <= element.clientWidth;
          })
        ).toBe(true);
      }
      if (width <= 760) {
        const first = await cards.nth(0).boundingBox();
        const second = await cards.nth(1).boundingBox();
        const third = await cards.nth(2).boundingBox();
        expect(second!.y).toBe(first!.y);
        expect(third!.y).toBeGreaterThan(first!.y);
        expect(box!.y + box!.height).toBeLessThan(780);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      await cards.first().focus();
      await expect(cards.first()).toBeFocused();
      expect(
        await cards.first().evaluate((element) => getComputedStyle(element).outlineStyle)
      ).toBe('solid');
      await page.screenshot({
        path: testInfo.outputPath('categories.png'),
        animations: 'disabled'
      });
      await section.getByRole('link', { name: /Chauffage et chauffe-eau/ }).click();
      await expect(page).toHaveURL(/\/categories\/chauffage$/);
    });
  }
}
