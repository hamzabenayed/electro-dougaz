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
      const carrierRequests: Array<{ path: string; body: unknown }> = [];
      const tracking = {
        reference: 'BX1000250',
        statut: 'en_attente',
        tentatives_livraison: 0,
        historique: [{ statut_apres: 'en_attente', created_at: '2026-12-01T10:00:00Z' }]
      };
      await page.route(/\/api\/(?:v1\/|admin\/)/, async (route) => {
        const path = new URL(route.request().url()).pathname.replace(/^\/api(?:\/v1)?/, '');
        let data: unknown = [];
        if (path.includes('/boxly/'))
          carrierRequests.push({ path, body: route.request().postDataJSON() });
        if (path.endsWith('/boxly/tracking')) {
          shipment = { ...shipment, tracking, syncedAt: '2026-12-01T11:00:00Z' };
          data = tracking;
        }
        if (path.endsWith('/boxly/bordereau'))
          data = {
            reference: 'BX1000250',
            format: 'pdf',
            destinataire_nom: 'Ahmed Test',
            destinataire_ville: 'Sfax',
            cod: '45.50',
            client_nom: 'Test Store',
            client_code: 'CLT-TEST'
          };
        if (path.endsWith('/boxly/cancel')) {
          shipment = { ...shipment, cancellationState: 'confirmed' };
          data = { cancelled: true };
        }
        if (path === '/admin/boxly/parcels')
          data = {
            data: [{ reference: 'BX1000250', statut: 'en_attente' }],
            total: 1,
            per_page: 20,
            current_page: 1,
            last_page: 1
          };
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
      await page.getByLabel(/Deuxième téléphone/).fill('+216 55 443 322');
      await page.getByLabel(/Poids \(optionnel/).fill('1,2');
      await page.getByLabel(/Nature \/ contenu/).fill('Téléphone');
      await page.getByLabel('Colis fragile').check();
      await expect(confirm).toBeEnabled();
      await expect(page.locator('body')).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
      ).toBe(true);
      await city.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath('boxly-form.png') });
      await confirm.click();
      await expect(page.getByText('En attente de transmission', { exact: true })).toBeVisible();
      expect(requests).toEqual([
        {
          status: 'confirmed',
          deliveryCity: 'Sfax',
          boxlyOptions: {
            destinataire_telephone2: '55443322',
            poids: 1.2,
            nature: 'Téléphone',
            notes: 'Commande ED-TEST',
            nb_pieces: 1,
            fragile: true,
            ouvrable: false
          }
        }
      ]);
      await expect(page.getByRole('button', { name: 'Annulée', exact: true })).toBeDisabled();
      shipment = { state: 'uncertain', reference: null, city: 'Sfax', cod: '45.5' };
      await page.getByRole('button', { name: 'Actualiser l’envoi' }).click();
      await expect(page.getByText(/Ne recréez pas le colis/)).toBeVisible();
      expect(
        await page
          .getByRole('button', { name: 'Actualiser l’envoi' })
          .evaluate((button) => button.getBoundingClientRect().height)
      ).toBeGreaterThanOrEqual(44);
      shipment = {
        state: 'created',
        reference: 'BX1000250',
        city: 'Sfax',
        cod: '45.5',
        cancellationState: null
      };
      await page.getByRole('button', { name: 'Actualiser l’envoi' }).click();
      await page.getByRole('button', { name: 'Synchroniser le suivi' }).click();
      await expect(page.getByRole('list', { name: 'Historique Boxly' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Traçabilité de la commande' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Finances gérées dans Boxly' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Enregistrer le mouvement' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Livrée', exact: true })).toHaveCount(0);
      const preparation = page.getByRole('button', { name: 'En préparation', exact: true });
      await expect(preparation).toBeEnabled();
      const activeShipment = shipment;
      shipment = {
        ...shipment,
        carrierStatus: 'annule',
        tracking: { ...tracking, statut: 'annule' }
      };
      await page.getByRole('button', { name: 'Actualiser l’envoi' }).click();
      await expect(preparation).toBeDisabled();
      await expect(page.getByText(/La mise en préparation est bloquée/)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Annulée', exact: true })).toBeDisabled();
      expect(requests).toHaveLength(1);
      shipment = activeShipment;
      await page.getByRole('button', { name: 'Actualiser l’envoi' }).click();
      await expect(preparation).toBeEnabled();
      await page.getByRole('button', { name: 'Consulter les données du bordereau' }).click();
      await expect(page.getByText('Test Store (CLT-TEST)')).toBeVisible();
      await page.getByText('Rechercher dans le compte Boxly', { exact: true }).click();
      await page.getByLabel('Nom ou recherche').fill('Ahmed');
      await page.getByRole('button', { name: 'Rechercher les colis', exact: true }).click();
      await expect(page.getByText(/1 résultat\(s\), page 1\/1/)).toBeVisible();
      await page.getByText('Annuler le colis chez Boxly', { exact: true }).click();
      await page.getByLabel('Raison (optionnelle)').fill('Test cancellation');
      page.once('dialog', (dialog) => dialog.accept());
      await page.getByRole('button', { name: 'Confirmer l’annulation Boxly' }).click();
      await expect(page.getByRole('button', { name: 'Annulée', exact: true })).toBeEnabled();
      expect(carrierRequests).toEqual([
        { path: '/admin/orders/test-order/boxly/tracking', body: {} },
        { path: '/admin/orders/test-order/boxly/bordereau', body: { format: 'pdf' } },
        { path: '/admin/boxly/parcels', body: { search: 'Ahmed', per_page: 20 } },
        { path: '/admin/orders/test-order/boxly/cancel', body: { raison: 'Test cancellation' } }
      ]);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
      ).toBe(true);
      await page.getByRole('heading', { name: 'Suivi transporteur' }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath('boxly-operations.png') });
    });
  }
