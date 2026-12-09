import { expect, test, type Page } from '@playwright/test';

async function expectDockedNavigation(page: Page) {
  const navigation = page.getByRole('navigation', { name: 'Navigation mobile', exact: true });
  await expect(navigation).toBeVisible();
  await expect(navigation).toHaveCount(1);
  const box = (await navigation.boundingBox())!;
  expect(box.x).toBe(0);
  expect(box.width).toBe(page.viewportSize()!.width);
  expect(box.y + box.height).toBeCloseTo(page.viewportSize()!.height, 0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const control of await navigation.locator('a, button').all()) {
    const bounds = (await control.boundingBox())!;
    expect(bounds.width).toBeGreaterThanOrEqual(44);
    expect(bounds.height).toBeGreaterThanOrEqual(44);
  }
  return navigation;
}

for (const width of [320, 390, 1024, 1366]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(`${width}px ${colorScheme}`, () => {
      test.use({
        viewport: { width, height: 900 },
        hasTouch: true,
        colorScheme,
        reducedMotion: 'reduce'
      });
      test('bottom navigation persists across public pages and clears content', async ({
        page
      }, info) => {
        await page.route('**/api/v1/**', async (route) => {
          const url = new URL(route.request().url());
          const response = await route.fetch({
            url: `http://127.0.0.1:4101${url.pathname}${url.search}`
          });
          await route.fulfill({ response });
        });
        await page.addInitScript(() =>
          localStorage.setItem(
            'electro-dougaz-cart-v2',
            JSON.stringify([
              {
                id: 'variant-black',
                variantId: 'variant-black',
                slug: 'smartphone-demo',
                name: 'Smartphone Démo',
                price: 800,
                quantity: 1,
                stock: 5
              }
            ])
          )
        );
        await page.goto('/');
        let nav = await expectDockedNavigation(page);
        await nav.getByRole('link', { name: 'Suivi', exact: true }).click();
        await expect(page).toHaveURL(/\/suivi-commande$/);
        nav = await expectDockedNavigation(page);
        await expect(nav.getByRole('link', { name: 'Suivi', exact: true })).toHaveAttribute(
          'aria-current',
          'page'
        );
        await nav.getByRole('link', { name: 'Catégories', exact: true }).click();
        await expect(page).toHaveURL(/\/#categories$/);
        const categories = page.locator('#categories:visible');
        await expect(categories).toBeInViewport();
        // Repeated taps on the same hash must bring users back after scrolling away.
        for (let attempt = 0; attempt < 2; attempt++) {
          await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
          await expect(categories).not.toBeInViewport();
          await nav.locator('a[href="/#categories"]').click();
          await expect(categories).toBeInViewport();
          await expect(page).toHaveURL(/\/#categories$/);
        }
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await nav.locator('a[href="/#categories"]').focus();
        await page.keyboard.press('Enter');
        await expect(categories).toBeInViewport();
        for (const path of [
          '/panier',
          '/commande',
          '/contact',
          '/garantie',
          '/recherche',
          '/categories/smartphones',
          '/produits/smartphone-demo'
        ]) {
          await page.goto(path);
          nav = await expectDockedNavigation(page);
          if (path === '/panier' || path === '/commande') {
            await expect(nav.getByRole('button', { name: /Panier/ })).toHaveClass(/active/);
          }
          if (path === '/commande' && width <= 390) {
            // Simulate the reduced viewport of a keyboard without submitting an order.
            await page.setViewportSize({ width, height: 500 });
            const field = page.getByRole('textbox', { name: 'Prénom', exact: true });
            await field.fill('Test');
            await field.scrollIntoViewIfNeeded();
            await expectDockedNavigation(page);
            const fieldBox = (await field.boundingBox())!;
            expect(fieldBox.y + fieldBox.height).toBeLessThanOrEqual((await nav.boundingBox())!.y);
            await page.setViewportSize({ width, height: 900 });
          }
          await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
          // Smooth scroll is disabled by reduced-motion so footer geometry is stable.
          await expect
            .poll(async () => {
              // Streamed help pages can briefly retain a hidden fallback footer.
              const footer = (await page.locator('.site-footer:visible').boundingBox())!;
              const bar = (await nav.boundingBox())!;
              return footer.y + footer.height <= bar.y + 1;
            })
            .toBe(true);
        }
        const buyBar = page.locator('.mobile-buy-bar');
        if (width <= 700) {
          await buyBar.scrollIntoViewIfNeeded();
          expect(
            (await buyBar.boundingBox())!.y + (await buyBar.boundingBox())!.height
          ).toBeLessThanOrEqual((await nav.boundingBox())!.y + 1);
        }
        await nav.getByRole('button', { name: /Panier/ }).click();
        const drawer = page.getByRole('dialog', { name: /Mon panier/ });
        await expect(drawer).toBeVisible();
        await drawer.getByRole('button', { name: 'Fermer le panier' }).click();
        await expectDockedNavigation(page);
        // Deterministic gesture-area simulation; native env() insets need a real-device check.
        await page.addStyleTag({ content: ':root { --storefront-safe-bottom: 34px; }' });
        await expectDockedNavigation(page);
        await expect(nav).toHaveCSS('height', '102px');
        await page.screenshot({ path: info.outputPath('navigation-safe-area.png') });
        if (width === 390) {
          await page.setViewportSize({ width: 844, height: 390 });
          await expectDockedNavigation(page);
          await page.screenshot({ path: info.outputPath('navigation-landscape.png') });
        }
        await page.emulateMedia({ media: 'print' });
        await expect(nav).not.toBeVisible();
      });
    });
  }
}

test('wide desktop and admin keep their existing navigation without a bottom spacer', async ({
  page
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/contact');
  await expect(
    page.getByRole('navigation', { name: 'Navigation mobile', exact: true })
  ).not.toBeVisible();
  await expect(page.locator('body')).toHaveCSS('padding-bottom', '0px');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin/connexion');
  await expect(page.locator('.mobile-bottom-nav')).toHaveCount(0);
  await expect(page.locator('body')).toHaveCSS('padding-bottom', '0px');
});
