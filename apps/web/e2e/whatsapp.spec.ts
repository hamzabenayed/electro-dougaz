import { expect, test, type Page } from '@playwright/test';

function productQuantity(page: Page) {
  // Ignore inaccessible streamed copies, not genuine visible duplicates.
  return page.getByRole('combobox', { name: 'Quantité', exact: true });
}

for (const hiddenAttribute of ['hidden', 'style="display:none"']) {
  test(`quantity selector ignores a ${hiddenAttribute} copy but rejects accessible duplicates`, async ({
    page
  }) => {
    const field = (id: string) =>
      `<label for="${id}">Quantité</label><select id="${id}"><option value="1">1</option><option value="2">2</option></select>`;
    await page.setContent(
      `<div id="streamed" ${hiddenAttribute}>${field('hidden-quantity')}</div>${field('quantity')}`
    );
    const quantity = productQuantity(page);
    await expect(page.getByLabel('Quantité', { exact: true })).toHaveCount(2);
    await expect(quantity).toHaveCount(1);
    await quantity.selectOption('2');
    await expect(quantity).toHaveValue('2');
    await expect(page.locator('#streamed select')).toHaveValue('1');
    await page.locator('#streamed').evaluate((element) => {
      element.removeAttribute('hidden');
      element.removeAttribute('style');
    });
    await expect(quantity).toHaveCount(2);
    await expect(quantity.selectOption('1', { timeout: 500 })).rejects.toThrow(
      /strict mode violation/
    );
  });
}

function trackingFields(page: Page) {
  // Role locators exclude hidden streamed copies, while retaining strictness
  // if the page ever renders two accessible fields with the same name.
  return {
    reference: page.getByRole('textbox', { name: 'Référence de commande', exact: true }),
    phone: page.getByRole('textbox', { name: 'Numéro de téléphone', exact: true })
  };
}

for (const hiddenAttribute of ['hidden', 'style="display:none"']) {
  test(`tracking fields ignore a ${hiddenAttribute} copy but reject visible duplicates`, async ({
    page
  }) => {
    const fields = `
      <label>Référence de commande<input name="reference" /></label>
      <label>Numéro de téléphone<input name="phone" type="tel" /></label>
    `;
    // Keep the hidden copy first: selecting .first() would fill the wrong form.
    await page.setContent(`<div id="streamed" ${hiddenAttribute}>${fields}</div>${fields}`);
    const { reference, phone } = trackingFields(page);
    await expect(page.getByLabel('Référence de commande', { exact: true })).toHaveCount(2);
    await expect(page.getByLabel('Numéro de téléphone', { exact: true })).toHaveCount(2);
    await expect(reference).toHaveCount(1);
    await expect(phone).toHaveCount(1);
    await reference.fill('ED-2026-000001');
    await phone.fill('22123456');
    await expect(reference).toHaveValue('ED-2026-000001');
    await expect(phone).toHaveValue('22123456');
    for (const input of await page.locator('#streamed input').all()) {
      await expect(input).toHaveValue('');
    }
    await page.locator('#streamed').evaluate((element) => {
      element.removeAttribute('hidden');
      element.removeAttribute('style');
    });
    await expect(reference).toHaveCount(2);
    await expect(phone).toHaveCount(2);
    await expect(reference.fill('must-not-select-a-duplicate', { timeout: 500 })).rejects.toThrow(
      /strict mode violation/
    );
    await expect(phone.fill('must-not-select-a-duplicate', { timeout: 500 })).rejects.toThrow(
      /strict mode violation/
    );
  });
}

for (const width of [320, 390, 768, 1440]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`product WhatsApp actions ${width}px ${colorScheme}`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.goto('/produits/smartphone-demo?option=variant-blue&private=never-share');
      const purchase = page.getByRole('link', { name: /Acheter maintenant sur WhatsApp/ });
      await expect(purchase).toBeVisible();
      const quantity = productQuantity(page);
      await expect(quantity).toHaveCount(1);
      await expect(quantity).toBeEnabled();
      await quantity.selectOption('2');
      await expect(quantity).toHaveValue('2');
      await expect(purchase).toHaveAttribute('href', /Quantit%C3%A9%20demand%C3%A9e%20%3A%202/);
      const purchaseHref = new URL((await purchase.getAttribute('href'))!);
      expect(purchaseHref.origin).toBe('https://wa.me');
      expect(purchaseHref.pathname).toBe('/21620000000');
      expect(purchaseHref.searchParams.get('text')).toContain('je souhaite commander');
      expect(purchaseHref.searchParams.get('text')).toContain('BLUE-256');
      expect(purchaseHref.searchParams.get('text')).toContain('Quantité demandée : 2');
      expect(purchaseHref.searchParams.get('text')).not.toContain('private');
      await expect(purchase).toHaveAttribute('target', '_blank');
      await expect(purchase).toHaveAttribute('rel', 'noopener noreferrer');
      await expect(purchase.locator('svg[aria-hidden="true"]')).toBeVisible();
      expect(await purchase.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(
        'rgb(37, 211, 102)'
      );
      expect(await purchase.evaluate((element) => getComputedStyle(element).color)).toBe(
        'rgb(6, 45, 22)'
      );
      await purchase.evaluate((element) =>
        element.scrollIntoView({ block: 'center', behavior: 'instant' })
      );
      const purchaseBox = (await purchase.boundingBox())!;
      expect(purchaseBox.height).toBeGreaterThanOrEqual(48);
      expect(purchaseBox.x).toBeGreaterThanOrEqual(0);
      expect(purchaseBox.x + purchaseBox.width).toBeLessThanOrEqual(width);
      const purchaseBar = page.locator('.mobile-buy-bar:visible');
      if (await purchaseBar.count())
        expect(purchaseBox.y + purchaseBox.height).toBeLessThanOrEqual(
          (await purchaseBar.boundingBox())!.y
        );
      await purchase.focus();
      await expect(purchase).toBeFocused();
      expect(await purchase.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe(
        'solid'
      );
      await page.screenshot({ path: testInfo.outputPath('whatsapp-buy.png') });
      const panel = page.getByRole('region', { name: 'Questions et partage du produit' });
      const enquiry = panel.getByRole('link', { name: /Poser une question/ });
      await expect(enquiry).toBeVisible();
      const href = new URL((await enquiry.getAttribute('href'))!);
      expect(href.pathname).toBe('/21620000000');
      expect(href.searchParams.get('text')).toContain('BLUE-256');
      expect(href.searchParams.get('text')).toContain(
        'https://electro-dougaz.tn/produits/smartphone-demo?option=variant-blue'
      );
      expect(href.searchParams.get('text')).not.toContain('private');
      await page.getByRole('button', { name: /Rouge.*256 Go/ }).click();
      expect(new URL((await enquiry.getAttribute('href'))!).searchParams.get('text')).toContain(
        'RED-256'
      );
      await expect(page.getByRole('button', { name: /Ajouter .* au panier/ })).toBeDisabled();
      await expect(page.getByRole('button', { name: /Acheter maintenant/ })).toBeDisabled();
      await page.evaluate(() =>
        document.documentElement.style.setProperty('--storefront-safe-bottom', '34px')
      );
      await panel.evaluate((element) =>
        element.scrollIntoView({ block: 'center', behavior: 'instant' })
      );
      for (const link of await panel.getByRole('link').all()) {
        const box = (await link.boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        const buy = page.locator('.mobile-buy-bar:visible');
        if (await buy.count())
          expect(box.y + box.height).toBeLessThanOrEqual((await buy.boundingBox())!.y);
        await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      await page.screenshot({ path: testInfo.outputPath('whatsapp.png') });
    });
  }
}

test('order support appears only after successful lookup and shares no tracking credentials', async ({
  page
}) => {
  await page.route('**/api/v1/settings', (route) =>
    route.fulfill({ json: { whatsapp: '21620000000' } })
  );
  await page.route('**/api/v1/orders/track', (route) =>
    route.fulfill({ json: { reference: 'ED-2026-000001', status: 'confirmed' } })
  );
  await page.goto('/suivi-commande');
  const support = page.getByRole('region', { name: 'Assistance pour cette commande' });
  await expect(support).toHaveCount(0);
  const { reference, phone } = trackingFields(page);
  await reference.fill('ED-2026-000001');
  await phone.fill('22123456');
  await page.getByRole('button', { name: 'Afficher le suivi' }).click();
  const link = support.getByRole('link', { name: /sur WhatsApp/ });
  await expect(link).toBeVisible();
  const message = new URL((await link.getAttribute('href'))!).searchParams.get('text')!;
  expect(message).toContain('ED-2026-000001');
  expect(message).not.toMatch(/22123456|https?:|token|admin/i);
});
