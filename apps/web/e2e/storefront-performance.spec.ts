import { expect, test } from '@playwright/test';

test('storefront CSS stays below budget and admin styling stays on admin routes', async ({
  page
}) => {
  await page.goto('/');
  const cssUrls = await page
    .locator('link[rel="stylesheet"]')
    .evaluateAll((links) => links.map((l) => (l as HTMLLinkElement).href));
  const sheets = await Promise.all(
    cssUrls.map(async (url) => (await page.request.get(url)).text())
  );
  const css = sheets.join('');
  expect(Buffer.byteLength(css)).toBeLessThan(75000);
  expect(css).not.toContain('.admin-promotion-switch');
  await page.goto('/admin/connexion');
  const adminUrls = await page
    .locator('link[rel="stylesheet"]')
    .evaluateAll((links) => links.map((l) => (l as HTMLLinkElement).href));
  const adminSheets = await Promise.all(
    adminUrls.map(async (url) => (await page.request.get(url)).text())
  );
  expect(adminSheets.join('')).toContain('.admin-promotion-switch');
});

test('fallback is tiny, revalidates and remains safe for invalid paths', async ({ request }) => {
  const response = await request.get('/local-images/no-such-fixture');
  expect(response.status()).toBe(200);
  expect((await response.body()).length).toBeLessThan(1024);
  expect(response.headers()['content-type']).toBe('image/svg+xml');
  const again = await request.get('/local-images/no-such-fixture', {
    headers: { 'If-None-Match': response.headers().etag! }
  });
  expect(again.status()).toBe(304);
  expect((await again.body()).length).toBe(0);
});

test('product purchase UI streams before slow accessories finish', async ({ page }) => {
  await page.route('**/api/v1/media/**', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"/>'
    })
  );
  await page.goto('/produits/slow-accessories-demo', { waitUntil: 'commit' });
  await expect(page.getByRole('heading', { name: 'Smartphone Démo', exact: true })).toBeVisible();
  await expect(page.getByText('Chargement des suggestions…')).toBeVisible();
  await expect(page.getByRole('link', { name: /Acheter maintenant sur WhatsApp/ })).toHaveAttribute(
    'href',
    /^https:\/\/wa\.me\//
  );
  await expect(
    page.getByRole('heading', { name: 'Accessoire différé', exact: true })
  ).toBeVisible();
});

test('phone search fetches summary records and thumbnail-sized sources', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/v1/media/**', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"/>'
    })
  );
  await page.route('**/api/v1/categories', (route) => route.fulfill({ json: [] }));
  let summary = false;
  await page.route('**/api/v1/products?*', async (route) => {
    summary = new URL(route.request().url()).searchParams.get('view') === 'summary';
    await route.fulfill({
      json: [
        {
          id: 'fixture',
          name: 'Demo phone',
          slug: 'smartphone-demo',
          category: { name: 'Phones' },
          images: [{ id: 'thumbnail' }],
          variant: { id: 'v', priceMillimes: 1000, stockQuantity: 1 }
        }
      ]
    });
  });
  await page.goto('/');
  const search = page.locator('.store-search:visible');
  await search.getByRole('combobox').fill('Demo');
  const image = search.locator('.search-option-image img');
  await expect(image).toBeVisible();
  expect(summary).toBe(true);
  await expect(image).toHaveAttribute('sizes', '48px');
  await expect
    .poll(() => image.evaluate((img) => (img as HTMLImageElement).currentSrc))
    .toContain('width=96');
});
