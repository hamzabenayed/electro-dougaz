import { expect, test, type Page } from '@playwright/test';
import { expectCategoryCardUnobscured } from './support/category-layout';

async function mockCategoryPhotos(page: Page) {
  await page.route('**/categories/*/cover?*', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#e9edff"/><rect x="80" y="30" width="160" height="110" rx="8" fill="#3046bc"/><path d="M130 160h60" stroke="#111827" stroke-width="8"/></svg>'
    })
  );
}

test('category bounds allow section padding below the fold but reject actual card overlap', async ({
  page
}) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await page.setContent(`<style>
    body { margin: 0; }
    section { position: absolute; top: 673.328125px; padding-bottom: 16px; }
    .category-card { display: block; width: 180px; height: 100px; }
    .mobile-bottom-nav { position: fixed; bottom: 0; width: 100%; height: 68px; }
  </style><section><a class="category-card" href="#">Category</a></section><nav class="mobile-bottom-nav"></nav>`);
  const card = page.getByRole('link', { name: 'Category' });
  const section = (await page.locator('section').boundingBox())!;
  expect(section.y + section.height).toBeGreaterThan(780);
  await expectCategoryCardUnobscured(card);
  await card.evaluate((element) => {
    (element as HTMLElement).style.height = '120px';
  });
  await expect(expectCategoryCardUnobscured(card, 400)).rejects.toThrow(
    /Category card must be reachable/
  );
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`category cards remain reachable on short phones with safe area and wrapped labels ${colorScheme}`, async ({
    page
  }) => {
    await page.setViewportSize({ width: 390, height: 568 });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await mockCategoryPhotos(page);
    await page.goto('/');
    await page.evaluate(() =>
      document.documentElement.style.setProperty('--storefront-safe-bottom', '34px')
    );
    await expect
      .poll(() =>
        page
          .locator('.mobile-bottom-nav:visible')
          .evaluate(
            (nav) =>
              parseFloat(getComputedStyle(nav).paddingBottom) -
              0.3 * parseFloat(getComputedStyle(document.documentElement).fontSize)
          )
      )
      .toBeCloseTo(34, 1);
    await page.addStyleTag({
      content:
        '.category-shortcuts .category-card strong { font-size: 1.1rem; font-family: Arial, sans-serif; }'
    });
    const cards = page
      .getByRole('region', { name: 'Achetez par catégorie' })
      .locator('.category-card');
    await expect(cards).toHaveCount(5);
    for (const card of await cards.all()) {
      await card.evaluate((element) =>
        element.scrollIntoView({ block: 'center', behavior: 'instant' })
      );
      await expectCategoryCardUnobscured(card);
    }
  });
}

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
      await mockCategoryPhotos(page);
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
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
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
        for (const card of await cards.all()) await expectCategoryCardUnobscured(card);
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
  let releaseScripts!: () => void;
  const scriptsReady = new Promise<void>((resolve) => {
    releaseScripts = resolve;
  });
  await page.route(/\/_next\/static\/.*\.js(?:\?|$)/, async (route) => {
    await scriptsReady;
    await route.continue();
  });
  await page.route('**/categories/*/cover?*', (route) => route.fulfill({ status: 404, body: '' }));
  const section = page.getByRole('region', { name: 'Achetez par catégorie' });
  try {
    await page.goto('/', { waitUntil: 'commit' });
    const photos = section.locator('.category-cover img');
    await expect(photos).toHaveCount(3);
    for (const photo of await photos.all()) await photo.scrollIntoViewIfNeeded();
    // Fail all photos before hydration: onError alone cannot reliably recover them.
    await expect
      .poll(() =>
        photos.evaluateAll(
          (images: HTMLImageElement[]) =>
            images.length === 3 &&
            images.every((image) => image.complete && image.naturalWidth === 0)
        )
      )
      .toBe(true);
  } finally {
    releaseScripts();
  }
  await expect(section.locator('.category-cover img')).toHaveCount(0);
  await expect(section.locator('.category-icon')).toHaveCount(5);
  await section.getByRole('link', { name: /TV & image/ }).click();
  await expect(page).toHaveURL(/\/categories\/tv-image$/);
});
