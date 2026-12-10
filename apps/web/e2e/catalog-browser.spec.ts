import { expect, test } from '@playwright/test';

for (const width of [320, 390, 1024, 1440]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(`catalogue ${width}px ${colorScheme}`, () => {
      test.use({
        viewport: { width, height: 900 },
        hasTouch: width < 1440,
        colorScheme,
        reducedMotion: 'reduce'
      });
      test('keeps products, filters and both bottom bars usable', async ({ page }, info) => {
        await page.goto('/recherche?q=card-showcase');
        const controls = page.getByRole('search', {
          name: 'Rechercher dans le catalogue',
          exact: true
        });
        const cards = page.locator('.catalog-grid .catalog-card');
        await expect(cards).toHaveCount(3);
        if (width <= 600) {
          const first = (await cards.nth(0).boundingBox())!;
          const second = (await cards.nth(1).boundingBox())!;
          expect(first.y).toBeCloseTo(second.y, 0);
          expect(second.x).toBeGreaterThan(first.x + first.width);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true
        );
        if (width <= 1024) {
          const nav = page.locator('.mobile-bottom-nav');
          const bar = (await controls.boundingBox())!;
          expect(bar.y + bar.height).toBeCloseTo((await nav.boundingBox())!.y, 0);
          await expect(page.locator('.inner-search')).not.toBeVisible();
          await page.addStyleTag({ content: ':root { --storefront-safe-bottom: 34px; }' });
          const safeBar = (await controls.boundingBox())!;
          expect(safeBar.y + safeBar.height).toBeCloseTo((await nav.boundingBox())!.y, 0);
          await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
          await expect
            .poll(async () => {
              const footer = (await page.locator('.site-footer:visible').boundingBox())!;
              return footer.y + footer.height <= (await controls.boundingBox())!.y + 1;
            })
            .toBe(true);
        } else {
          await expect(controls).toHaveCSS('position', 'relative');
          await expect(page.locator('.mobile-bottom-nav')).not.toBeVisible();
        }
        await controls.locator('summary').click();
        const panel = controls.getByRole('group', { name: 'Filtres du catalogue' });
        await expect(panel).toBeVisible();
        const bounds = (await panel.boundingBox())!;
        expect(bounds.y).toBeGreaterThanOrEqual(0);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
        await panel.getByLabel('Prix minimum (DT)').focus();
        await page.keyboard.press('Escape');
        await expect(panel).not.toBeVisible();
        await expect(controls.locator('summary')).toBeFocused();
        if (width === 390) {
          await page.setViewportSize({ width, height: 450 });
          await controls.locator('summary').click();
          await panel
            .getByRole('button', { name: 'Appliquer les filtres' })
            .scrollIntoViewIfNeeded();
          await expect(
            panel.getByRole('button', { name: 'Appliquer les filtres' })
          ).toBeInViewport();
          await panel.getByRole('button', { name: 'Fermer les filtres' }).click();
          await page.setViewportSize({ width, height: 900 });
        }
        await page.evaluate(() => scrollTo(0, 0));
        await page.screenshot({ path: info.outputPath('catalogue.png'), fullPage: false });
      });
    });
  }
}

test('search retains filters, chips retain criteria, and reset clears them', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/recherche');
  const controls = page.getByRole('search', { name: 'Rechercher dans le catalogue', exact: true });
  await controls.locator('summary').click();
  await controls.getByLabel('Prix maximum (DT)').fill('900');
  await controls.getByLabel('Disponibles uniquement').check();
  await controls.getByLabel('En promotion', { exact: true }).check();
  await controls.getByLabel('Trier par').selectOption('price_asc');
  await controls.getByRole('button', { name: 'Fermer les filtres' }).click();
  await controls.getByRole('searchbox').fill('Smartphone');
  await controls.getByRole('searchbox').press('Enter');
  await expect(page).toHaveURL(/q=Smartphone/);
  const parameters = new URL(page.url()).searchParams;
  expect(parameters.get('max')).toBe('900');
  expect(parameters.get('available')).toBe('1');
  expect(parameters.get('promotion')).toBe('1');
  expect(parameters.get('sort')).toBe('price_asc');
  await expect(page.locator('.catalog-card')).toHaveCount(1);
  await page
    .getByRole('navigation', { name: 'Catégories de produits' })
    .getByRole('link', { name: 'Smartphones', exact: true })
    .click();
  await expect(page).toHaveURL(/\/categories\/smartphones\?/);
  expect(new URL(page.url()).searchParams.get('max')).toBe('900');
  await controls.locator('summary').click();
  await expect(controls.getByLabel('Prix maximum (DT)')).toHaveValue('900');
  await controls.getByRole('link', { name: 'Réinitialiser les filtres' }).click();
  await expect(page).toHaveURL(/\/categories\/smartphones$/);
  await expect(controls.getByRole('searchbox')).toHaveValue('');
  await page
    .getByRole('navigation', { name: 'Catégories de produits' })
    .getByRole('link', { name: 'Tous les produits' })
    .click();
  await expect(page).toHaveURL(/\/recherche$/);
  await controls.getByRole('searchbox').fill('no-matching-product');
  await controls.getByRole('searchbox').press('Enter');
  await expect(page.getByRole('heading', { name: 'Aucun produit trouvé' })).toBeVisible();
});
