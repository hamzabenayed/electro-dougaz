import { expect, test } from '@playwright/test';

test('long A5 order documents continue on additional pages without clipping items', async ({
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
    path: info.outputPath('long-order-a5.pdf'),
    preferCSSPageSize: true,
    printBackground: true
  });
  expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)!.length).toBeGreaterThan(1);
});
