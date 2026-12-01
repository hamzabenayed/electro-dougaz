import { expect, test } from '@playwright/test';

for (const width of [360, 1440])
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`Boxly confirmation ${width} ${colorScheme}`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme });
      await page.addInitScript(() =>
        sessionStorage.setItem('electro-dougaz-admin-token', 'test-only')
      );
      let status = 'pending';
      let shipment: object | null = null;
      const requests: unknown[] = [];
      await page.route('**/api/v1/**', async (route) => {
        const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
        let data: unknown = [];
        if (path === '/admin/auth/me') data = { role: 'owner', displayName: 'Test' };
        if (path === '/admin/orders/test-order/status') {
          requests.push(route.request().postDataJSON());
          status = 'confirmed';
          shipment = { state: 'queued', reference: null, city: 'Sfax', cod: '45.5' };
        }
        if (path === '/admin/orders/test-order')
          data = {
            id: 'test-order',
            reference: 'ED-TEST',
            status,
            paymentMethod: 'cash_on_delivery',
            paymentStatus: 'pending',
            subtotalMillimes: 37500,
            deliveryMillimes: 8000,
            totalMillimes: 45500,
            createdAt: '2026-12-01T10:00:00Z',
            items: [],
            history: [],
            customer: {
              firstName: 'Ahmed',
              lastName: 'Test',
              phone: '22334455',
              address: 'Rue de test',
              governorate: 'Sfax'
            },
            boxly: { enabled: true, codMode: 'order_total', shipment }
          };
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(data)
        });
      });
      await page.goto('/admin/commandes/test-order');
      const confirm = page.getByRole('button', { name: 'Confirmée', exact: true });
      await expect(confirm).toBeDisabled();
      const city = page.getByLabel(/Ville \/ localité/);
      await city.fill('Sfax');
      await expect(confirm).toBeEnabled();
      await expect(page.locator('body')).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
      ).toBe(true);
      await city.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath('boxly-form.png') });
      await confirm.click();
      await expect(page.getByText('En attente de transmission', { exact: true })).toBeVisible();
      expect(requests).toEqual([{ status: 'confirmed', deliveryCity: 'Sfax' }]);
      await expect(page.getByRole('button', { name: 'Annulée', exact: true })).toBeDisabled();
      shipment = { state: 'uncertain', reference: null, city: 'Sfax', cod: '45.5' };
      await page.getByRole('button', { name: 'Actualiser Boxly' }).click();
      await expect(page.getByText(/Ne recréez pas le colis/)).toBeVisible();
    });
  }
