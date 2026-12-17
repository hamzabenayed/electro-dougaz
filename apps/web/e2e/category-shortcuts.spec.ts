import { expect, test } from '@playwright/test';

for (const width of [320, 390, 1440]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`category cover editor fits ${width}px ${colorScheme}`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme });
      await page.addInitScript(() =>
        sessionStorage.setItem('electro-dougaz-admin-token', 'synthetic-test-token')
      );
      let source = 'automatic';
      await page.route(/\/api\/(?:v1\/|admin\/)/, async (route) => {
        const path = new URL(route.request().url()).pathname.replace(/^\/api(?:\/v1)?/, '');
        if (path === '/admin/categories/category/cover' && route.request().method() === 'PUT') {
          expect(route.request().postDataJSON()).toEqual({ mediaId: 'media' });
          source = 'product';
          return route.fulfill({ json: { id: 'category' } });
        }
        if (path === '/admin/categories/category/cover' || path === '/admin/media/media') {
          return route.fulfill({
            contentType: 'image/svg+xml',
            body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#3046bc"/></svg>'
          });
        }
        let data: unknown = [];
        if (path === '/admin/auth/me') data = { role: 'owner', displayName: 'Responsable test' };
        if (path === '/admin/categories')
          data = [
            {
              id: 'category',
              name: 'Chauffage et chauffe-eau',
              slug: 'chauffage',
              isVisible: true,
              productCount: 1,
              coverSource: source,
              hasCustomCover: source === 'product'
            }
          ];
        if (path === '/admin/categories/category/cover-options')
          data = {
            items: [
              {
                id: 'media',
                productName: 'Chauffe-eau avec une longue référence de produit',
                alt: ''
              }
            ],
            hasMore: false
          };
        return route.fulfill({ json: data });
      });
      await page.goto('/admin/categories');
      const editor = page.getByRole('region', { name: 'Couverture de Chauffage et chauffe-eau' });
      await editor.getByRole('button', { name: 'Image de couverture' }).click();
      const choice = editor.getByRole('button', { name: /Choisir Chauffe-eau/ });
      await expect(choice).toBeVisible();
      await expect(editor.getByRole('img', { name: /Couverture/ })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      for (const button of await editor.getByRole('button').all()) {
        const bounds = await button.boundingBox();
        expect(bounds!.width).toBeGreaterThanOrEqual(44);
        expect(bounds!.height).toBeGreaterThanOrEqual(44);
        expect(bounds!.x).toBeGreaterThanOrEqual(0);
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
      }
      await editor.screenshot({ path: info.outputPath('category-cover-editor.png') });
      await choice.click();
      await expect(editor.getByRole('status')).toHaveText('Couverture enregistrée.');
      await expect(editor.getByText('Photo choisie', { exact: true })).toBeVisible();
    });
  }
}

for (const width of [320, 390, 430, 768, 1440]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`category shortcuts fit ${width}px ${colorScheme}`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 850 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.route('**/categories/*/cover?*', (route) =>
        route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#e9edff"/><rect x="80" y="30" width="160" height="110" rx="8" fill="#3046bc"/><path d="M130 160h60" stroke="#111827" stroke-width="8"/></svg>'
        })
      );
      await page.goto('/');
      const section = page.getByRole('region', { name: 'Achetez par catégorie' });
      const cards = section.locator('.category-card');
      await expect(cards).toHaveCount(5);
      await expect(section.locator('.category-cover img')).toHaveCount(3);
      for (const photo of await section.locator('.category-cover img').all()) {
        await photo.scrollIntoViewIfNeeded();
        await expect
          .poll(() =>
            photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)
          )
          .toBe(true);
        expect(await photo.evaluate((img) => getComputedStyle(img).objectFit)).toBe('contain');
      }
      await page.evaluate(() => window.scrollTo(0, 0));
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

test('broken category photos retain readable links and icon fallbacks', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await page.route('**/categories/*/cover?*', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  const section = page.getByRole('region', { name: 'Achetez par catégorie' });
  await section.scrollIntoViewIfNeeded();
  for (const card of await section.locator('.category-card').all())
    await card.scrollIntoViewIfNeeded();
  await expect(section.locator('.category-cover img')).toHaveCount(0);
  await expect(section.locator('.category-icon')).toHaveCount(5);
  await section.getByRole('link', { name: /TV & image/ }).click();
  await expect(page).toHaveURL(/\/categories\/tv-image$/);
});
