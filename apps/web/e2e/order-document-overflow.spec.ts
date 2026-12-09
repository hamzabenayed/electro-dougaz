import { expect, test } from '@playwright/test';
import { expectHalfA4SlipBounds } from './support/print-layout';

test('half-A4 bounds accept observed Windows and Linux font metrics', () => {
  for (const height of [(134 * 96) / 25.4, 521.28125]) {
    expectHalfA4SlipBounds({ x: 0, y: 0, width: 741, height });
  }
});

test('half-A4 bounds reject cut-line encroachment and misplaced or narrow slips', () => {
  const valid = { x: 0, y: 0, width: 741, height: 521.28125 };
  for (const invalid of [
    { ...valid, height: 528 }, // Includes the page margin and the 2 mm cut clearance.
    { ...valid, height: 600 },
    { ...valid, height: 400 },
    { ...valid, y: 20 },
    { ...valid, x: 20 },
    { ...valid, width: 500 },
    { ...valid, width: 800 },
    null
  ]) {
    expect(() => expectHalfA4SlipBounds(invalid)).toThrow();
  }
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`single order prints one full-width half-A4 slip ${colorScheme}`, async ({ page }, info) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme });
    const order = {
      id: 'single-order',
      reference: 'ED-2026-000005',
      status: 'cancelled',
      paymentMethod: 'cash_on_delivery',
      paymentStatus: 'pending',
      createdAt: '2026-12-08T10:00:00Z',
      subtotalMillimes: 4399000,
      deliveryMillimes: 8000,
      totalMillimes: 4407000,
      customer: {
        firstName: 'Client',
        lastName: 'Test',
        phone: '22334455',
        address: 'Adresse synthétique de livraison',
        governorate: 'Kairouan'
      },
      items: [
        {
          id: 'line',
          productName: 'Moto de test 125CC - Rouge',
          sku: 'MOTO-TEST',
          quantity: 1,
          unitPriceMillimes: 4399000,
          lineTotalMillimes: 4399000
        }
      ],
      history: Array.from({ length: 50 }, (_, i) => ({
        status: 'confirmed',
        at: '2026-12-08T10:00:00Z',
        actor: `Agent synthétique ${i}`
      }))
    };
    await page.route(/\/api\/(?:v1\/|admin\/)/, (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^\/api(?:\/v1)?/, '');
      return route.fulfill({
        json:
          path === '/admin/auth/me'
            ? { role: 'owner', displayName: 'Test' }
            : path === '/admin/orders/single-order'
              ? order
              : []
      });
    });
    await page.goto('/admin/commandes/single-order');
    const print = page.getByRole('button', { name: 'Imprimer / Enregistrer en PDF', exact: true });
    // The logo must load even below a long history, without scrolling to the preview.
    await expect(print).toBeEnabled();
    await print.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
    await page.screenshot({ path: info.outputPath('single-order-screen.png'), fullPage: true });

    for (const kind of ['combined', 'delivery', 'summary']) {
      await page.emulateMedia({ media: 'screen' });
      await page.getByRole('combobox', { name: /^Document/ }).selectOption(kind);
      await page.setViewportSize({ width: 741, height: 1100 });
      await page.emulateMedia({ media: 'print' });
      const pdf = await page.pdf({
        path: info.outputPath(`${kind}.pdf`),
        preferCSSPageSize: true,
        displayHeaderFooter: false,
        printBackground: true
      });
      expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)?.length).toBe(1);
      const mediaBox = pdf.toString('latin1').match(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/);
      expect(mediaBox).not.toBeNull();
      expect(Math.abs(Number(mediaBox![1]) - 595.28)).toBeLessThan(2);
      expect(Math.abs(Number(mediaBox![2]) - 841.89)).toBeLessThan(2);
      // Full A4 printable width, with physical margin/cut-line checks shared by batch printing.
      await page.setViewportSize({ width: 741, height: 1100 });
      const document = page.locator('.print-document');
      expectHalfA4SlipBounds(await document.boundingBox());
      await expect(document).toContainText('Ne pas encaisser');
      await expect(
        document.getByRole('img', { name: 'QR code vers le site Electro Dougaz' })
      ).toBeVisible();
      await expect(document.locator('a')).toHaveCount(0);
      await expect(
        page.getByRole('heading', { name: 'Traçabilité de la commande' })
      ).not.toBeVisible();
      await document.screenshot({ path: info.outputPath(`${kind}-print-preview.png`) });
    }
  });
}

test('long A4 order documents continue on additional pages without clipping items', async ({
  page
}, info) => {
  const order = {
    id: 'long-order',
    reference: 'ED-2026-000042',
    status: 'confirmed',
    paymentMethod: 'cash_on_delivery',
    paymentStatus: 'pending',
    createdAt: '2026-12-08T10:00:00Z',
    subtotalMillimes: 600000,
    deliveryMillimes: 8000,
    totalMillimes: 608000,
    collectedMillimes: 0,
    refundedMillimes: 0,
    customer: {
      firstName: 'Test',
      lastName: 'Client',
      phone: '22334455',
      address: 'Adresse synthétique',
      governorate: 'Tunis'
    },
    items: Array.from({ length: 60 }, (_, index) => ({
      id: `item-${index}`,
      productName: `Article de test ${index + 1}`,
      sku: `TEST-${index + 1}`,
      quantity: 1,
      unitPriceMillimes: 10000,
      lineTotalMillimes: 10000
    }))
  };
  await page.route(/\/api\/(?:v1\/|admin\/)/, (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api(?:\/v1)?/, '');
    return route.fulfill({
      json:
        path === '/admin/auth/me'
          ? { role: 'owner', displayName: 'Synthetic' }
          : path === '/admin/orders' || path === '/admin/orders/delivery-notes'
            ? [order]
            : []
    });
  });
  await page.goto('/admin/commandes');
  await page.getByLabel('Sélectionner cette page', { exact: true }).check();
  await page.getByRole('button', { name: 'Préparer la sélection (1/50)', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Imprimer / Enregistrer les bons en PDF', exact: true })
  ).toBeEnabled();
  await expect(page.locator('.document-items tbody tr')).toHaveCount(60);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.print-document')).toHaveCSS('overflow', 'visible');
  await expect(page.getByText('Article de test 60', { exact: true })).toBeVisible();
  const pdf = await page.pdf({
    path: info.outputPath('long-order-a4.pdf'),
    preferCSSPageSize: true,
    printBackground: true
  });
  expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)!.length).toBeGreaterThan(1);
});
