import { test, expect } from '@playwright/test';
import { expectHalfA4SlipBounds } from './support/print-layout';
test.use({ actionTimeout: 15_000 });

const category = {
  id: 'category',
  name: 'Smartphones',
  slug: 'smartphones',
  isVisible: true,
  productCount: 1
};
const product = {
  id: 'phone',
  name: 'Téléphone professionnel très longue référence 256 Go',
  slug: 'phone',
  status: 'published',
  category,
  variant: {
    id: 'variant',
    name: 'Standard',
    sku: 'PHONE-256',
    priceMillimes: 900000,
    stockQuantity: 0,
    lowStockThreshold: 3
  }
};
const orders = [1, 2].map((index) => ({
  id: `order-${index}`,
  reference: `ED-2026-01234567890123456789012${index}`,
  status: 'confirmed',
  paymentMethod: 'cash_on_delivery',
  paymentStatus: 'pending',
  subtotalMillimes: 1800000,
  deliveryMillimes: 8000,
  totalMillimes: 1808000,
  createdAt: '2026-11-09T08:00:00Z',
  customer: {
    firstName: 'Amira',
    lastName: `Test ${index}`,
    phone: '22000148',
    address: '10 avenue de la République, résidence Les Jasmins',
    governorate: 'Tunis'
  },
  items: [
    {
      id: `line-${index}`,
      productName: product.name,
      sku: product.variant.sku,
      quantity: 2,
      unitPriceMillimes: 900000,
      lineTotalMillimes: 1800000
    }
  ],
  collectedMillimes: 0,
  refundedMillimes: 0
}));

for (const width of [320, 390, 768, 1440])
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`admin operations ${width} ${colorScheme}`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme });
      await page.addInitScript(() =>
        sessionStorage.setItem('electro-dougaz-admin-token', 'synthetic-test-token')
      );
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      const requests: Array<{
        path: string;
        method: string;
        body: Record<string, unknown> | null;
        search: string;
      }> = [];
      let visible = true,
        emptyDeleted = false,
        quantity = 0;
      let history: Array<Record<string, unknown>> = [];
      let deleteAttempts = 0;
      await page.route(/\/api\/(?:v1\/|admin\/)/, async (route) => {
        const url = new URL(route.request().url()),
          path = url.pathname.replace(/^\/api(?:\/v1)?/, ''),
          method = route.request().method();
        const body = route.request().postDataJSON() as Record<string, unknown> | null;
        requests.push({ path, method, body, search: url.search });
        let data: unknown = [];
        if (path === '/admin/auth/me') data = { role: 'owner', displayName: 'Responsable test' };
        else if (path === '/admin/categories/category' && method === 'PATCH') {
          visible = !!body?.isVisible;
          data = { id: category.id };
        } else if (path === '/admin/categories/empty' && method === 'DELETE') {
          emptyDeleted = true;
          data = { id: 'empty' };
        } else if (path === '/admin/categories')
          data = [
            { ...category, isVisible: visible },
            ...(!emptyDeleted
              ? [
                  {
                    id: 'empty',
                    name: 'Catégorie vide',
                    slug: 'empty',
                    isVisible: true,
                    productCount: 0
                  }
                ]
              : [])
          ];
        else if (path === '/admin/products/phone' && method === 'DELETE') {
          deleteAttempts += 1;
          if (deleteAttempts === 1) {
            await route.fulfill({
              status: 409,
              json: { message: 'Produit lié à une commande : utilisez Brouillon.' }
            });
            return;
          }
          data = { id: 'phone' };
        } else if (path === '/admin/products/phone')
          data = { ...product, description: 'Synthetic test product' };
        else if (path === '/admin/products')
          data = url.searchParams.get('stock') === 'available' ? [] : [product];
        else if (path === '/admin/inventory')
          data = [
            {
              variantId: 'variant',
              productId: 'phone',
              productName: product.name,
              sku: product.variant.sku,
              stockQuantity: quantity,
              lowStockThreshold: 3,
              isLow: quantity <= 3
            }
          ];
        else if (path === '/admin/inventory/adjust') {
          const before = quantity;
          quantity += Number(body?.quantity);
          history = [
            {
              id: 'movement',
              createdAt: '2026-11-09T09:00:00Z',
              productName: product.name,
              variantName: 'Standard',
              sku: product.variant.sku,
              quantityDelta: quantity - before,
              stockBefore: before,
              stockAfter: quantity,
              reason: 'manual_adjustment',
              note: body?.note,
              actor: 'admin@example.test',
              orderReference: null
            }
          ];
          data = { variantId: 'variant', stockQuantity: quantity };
        } else if (path === '/admin/inventory/history') data = history;
        else if (path === '/admin/orders') data = orders;
        else if (path === '/admin/orders/delivery-notes')
          data =
            body?.mode === 'selection'
              ? orders.filter((order) => (body.ids as string[]).includes(order.id))
              : orders;
        await route.fulfill({ json: data });
      });
      page.on('dialog', (dialog) => void dialog.accept());
      await page.goto('/admin/categories');
      await page.getByRole('button', { name: 'Masquer Smartphones', exact: true }).click();
      await expect(
        page.getByText('Catégorie masquée dans la boutique.', { exact: true })
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Supprimer Smartphones', exact: true })
      ).toBeDisabled();
      await page.getByRole('button', { name: 'Afficher Smartphones', exact: true }).click();
      await expect(
        page.getByText('Catégorie visible dans la boutique.', { exact: true })
      ).toBeVisible();
      await page.getByRole('button', { name: 'Supprimer Catégorie vide', exact: true }).click();
      await expect(page.getByText('Catégorie supprimée.', { exact: true })).toBeVisible();
      await page.screenshot({ path: info.outputPath('categories.png'), fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );

      await page.goto('/admin/produits');
      await page.getByLabel('Disponibilité du stock').selectOption('out_of_stock');
      await expect(page.getByText('En rupture', { exact: true })).toBeVisible();
      await page.getByLabel('Disponibilité du stock').selectOption('available');
      await expect(page.getByRole('heading', { name: 'Aucun produit', exact: true })).toBeVisible();
      expect(
        requests.some(
          (request) =>
            request.path === '/admin/products' && request.search.includes('stock=out_of_stock')
        )
      ).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );

      await page.goto('/admin/produits/phone');
      const deletion = page.getByRole('region', { name: 'Suppression définitive' });
      await deletion.getByRole('button', { name: 'Supprimer définitivement ce produit' }).click();
      const confirmDelete = deletion.getByRole('button', {
        name: 'Confirmer la suppression définitive'
      });
      await expect(confirmDelete).toBeDisabled();
      await expect(deletion.getByLabel('Saisissez SUPPRIMER pour confirmer')).toBeFocused();
      await deletion.getByRole('button', { name: 'Conserver le produit' }).click();
      expect(deleteAttempts).toBe(0);
      await deletion.getByRole('button', { name: 'Supprimer définitivement ce produit' }).click();
      await deletion.getByLabel('Saisissez SUPPRIMER pour confirmer').fill('SUPPRIMER');
      await confirmDelete.scrollIntoViewIfNeeded();
      const deleteBounds = (await confirmDelete.boundingBox())!;
      expect(deleteBounds.height).toBeGreaterThanOrEqual(44);
      expect(deleteBounds.x).toBeGreaterThanOrEqual(0);
      expect(deleteBounds.x + deleteBounds.width).toBeLessThanOrEqual(width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      await page.screenshot({ path: info.outputPath('product-deletion.png'), fullPage: false });
      await confirmDelete.click();
      await expect(deletion.getByRole('alert')).toContainText('Brouillon');
      await expect(page).toHaveURL(/\/admin\/produits\/phone$/);
      await confirmDelete.click();
      await expect(page).toHaveURL(/\/admin\/produits$/);
      expect(deleteAttempts).toBe(2);

      await page.goto('/admin/stock');
      await page.getByLabel('Produit à modifier').selectOption('variant');
      await page.getByLabel(/Nombre d’unités/).fill('5');
      await page
        .getByLabel('Pourquoi modifiez-vous le stock ?')
        .selectOption('Livraison fournisseur reçue');
      await page.getByLabel(/Précisions/).fill('Bon fournisseur 124');
      await page.getByRole('button', { name: 'Enregistrer le changement' }).click();
      await expect(page.getByText('0 → 5', { exact: true })).toBeVisible();
      await expect(page.getByText('admin@example.test', { exact: true })).toBeVisible();
      await page.getByLabel('Mouvements', { exact: false }).selectOption('add');
      await page.getByRole('button', { name: 'Filtrer l’historique' }).click();
      await expect(page.getByText('0 → 5', { exact: true })).toBeVisible();
      await page.screenshot({ path: info.outputPath('stock-history.png'), fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );

      await page.goto('/admin/commandes');
      const selectPage = page.getByLabel('Sélectionner cette page', { exact: true });
      await expect(selectPage).toBeVisible();
      await expect(page.locator('.orders-table img')).toHaveCount(0);
      for (const input of await page.locator('.order-select input').all()) {
        await expect(input).toHaveCSS('width', '18px');
        await expect(input).toHaveCSS('height', '18px');
        const target = await input.locator('..').boundingBox();
        expect(target!.width).toBeGreaterThanOrEqual(44);
        expect(target!.height).toBeGreaterThanOrEqual(44);
      }
      const label = page.locator('.orders-selection-toolbar .order-select');
      // Flex items are blockified: computed display can be flex even for inline-flex CSS.
      await expect(label).toHaveCSS('display', /^(inline-)?flex$/);
      const box = (await selectPage.boundingBox())!;
      const text = (await label.locator('span').boundingBox())!;
      expect(text.x).toBeGreaterThan(box.x + box.width);
      expect(Math.abs(text.y + text.height / 2 - box.y - box.height / 2)).toBeLessThan(2);
      await page.getByLabel(`Sélectionner ${orders[0]!.reference}`, { exact: true }).check();
      await expect(selectPage).toHaveJSProperty('indeterminate', true);
      await expect(page.locator('.orders-selection-toolbar [role="status"]')).toHaveText(
        '1/50 commande(s) sélectionnée(s)'
      );
      await selectPage.focus();
      await page.keyboard.press('Space');
      await expect(selectPage).toBeChecked();
      await expect(selectPage).toHaveJSProperty('indeterminate', false);
      await page.screenshot({ path: info.outputPath('order-selection.png'), fullPage: true });
      await label.click();
      await expect(selectPage).not.toBeChecked();
      await expect(page.locator('.orders-table input:checked')).toHaveCount(0);
      await selectPage.check();
      await page.getByRole('button', { name: 'Préparer la sélection (2/50)', exact: true }).click();
      await expect(page.locator('.print-document')).toHaveCount(2);
      await expect(page.locator('.document-kicker').first()).toHaveText(
        'Facture / Bon de livraison'
      );
      await expect(
        page.locator('.print-document').first().locator('td[data-label="Prix unitaire (DT)"]')
      ).toBeVisible();
      if (width <= 600) {
        await expect(page.locator('.document-items tbody tr').first()).toHaveCSS('display', 'grid');
        await expect(page.locator('.document-items td[data-label="Total (DT)"]').first()).toHaveCSS(
          'white-space',
          'nowrap'
        );
      }
      await expect(
        page
          .locator('.print-document')
          .first()
          .getByText(/timbre/i)
      ).toHaveCount(0);
      const printButton = page.getByRole('button', {
        name: 'Imprimer / Enregistrer les bons en PDF',
        exact: true
      });
      await expect(printButton).toBeEnabled();
      await expect(page.locator('.document-details p').first()).toHaveCSS(
        'color',
        'rgb(82, 98, 122)'
      );
      expect(
        requests.find((request) => request.path === '/admin/orders/delivery-notes')?.body
      ).toEqual({ mode: 'selection', ids: ['order-1', 'order-2'] });
      await page.screenshot({ path: info.outputPath('batch-preview.png'), fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      await page.emulateMedia({ media: 'print' });
      await expect(page.locator('.print-document').first()).toHaveCSS('page', 'order-slip');
      const priority = page.locator('.print-document').first().locator('.document-priority');
      await expect(priority).toContainText('Amira');
      await expect(priority).toContainText('Total de la commande');
      await expect(page.locator('.admin-sidebar')).not.toBeVisible();
      await expect(page.locator('.print-document').first().locator('th').first()).toHaveCSS(
        'background-color',
        'rgb(36, 52, 153)'
      );
      expect(
        await page
          .locator('.print-document img')
          .evaluateAll((images) =>
            images.every((image) => (image as HTMLImageElement).naturalWidth > 0)
          )
      ).toBe(true);
      if (width === 1440 && colorScheme === 'light') {
        // Match A4's full printable width with 7 mm margins at 96 dpi.
        await page.setViewportSize({ width: 741, height: 1100 });
        const document = page.locator('.print-document').first();
        expectHalfA4SlipBounds(await document.boundingBox());
        const qr = document.getByRole('img', { name: 'QR code vers le site Electro Dougaz' });
        await expect(qr).toBeVisible();
        await qr.screenshot({ path: info.outputPath('printed-website-qr.png') });
        await page
          .locator('.print-document')
          .first()
          .screenshot({ path: info.outputPath('half-a4-print-preview.png') });
        const pdf = await page.pdf({
          path: info.outputPath('delivery-notes.pdf'),
          preferCSSPageSize: true,
          displayHeaderFooter: false,
          printBackground: true
        });
        expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)?.length).toBe(2);
        const mediaBox = pdf.toString('latin1').match(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/);
        expect(mediaBox).not.toBeNull();
        expect(Math.abs(Number(mediaBox![1]) - 595.28)).toBeLessThan(2);
        expect(Math.abs(Number(mediaBox![2]) - 841.89)).toBeLessThan(2);
        await expect(page.locator('.print-document a')).toHaveCount(0);
        await expect(page.locator('.print-document').first()).not.toContainText(
          'ne constitue pas une facture fiscale'
        );
      }
      await page.screenshot({ path: info.outputPath('print-preview.png'), fullPage: true });
      await page.emulateMedia({ media: 'screen' });
      await page.getByLabel('Commandes du', { exact: true }).fill('2026-11-09');
      await page.getByLabel('Au (inclus)', { exact: true }).fill('2026-11-09');
      await expect(page.locator('.print-document')).toHaveCount(0);
      await page.getByRole('button', { name: 'Préparer la période', exact: true }).click();
      await expect(page.locator('.print-document')).toHaveCount(2);
      expect(
        requests.filter((request) => request.path === '/admin/orders/delivery-notes').at(-1)?.body
      ).toEqual({ mode: 'dates', from: '2026-11-09', to: '2026-11-09' });
      expect(errors).toEqual([]);
    });
  }
