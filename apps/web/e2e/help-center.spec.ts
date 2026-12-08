import { expect, test } from '@playwright/test';

const settings = {
  phone: '+216 22 000 148',
  whatsapp: '21622000148',
  contactEmail: 'contact-boutique@example.test',
  address: '10 avenue de la République\nRésidence Les Jasmins, Tunis',
  openingHours: 'Du lundi au samedi : 9h–18h',
  deliveryMillimes: 8000,
  deliveryEstimate: '2 à 4 jours ouvrables'
};
const routes = [
  '/contact',
  '/livraison',
  '/garantie',
  '/suivi-commande',
  '/conditions',
  '/confidentialite',
  '/mentions-legales'
];

for (const width of [320, 390, 1440])
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`help pages ${width}px ${colorScheme}`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.route('**/api/v1/settings', (route) => route.fulfill({ json: settings }));
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      for (const path of routes) {
        await page.goto(path);
        const content = page.locator('.help-center:visible');
        await expect(content).toHaveCount(1);
        await expect(content.getByRole('heading', { level: 1 })).toBeVisible();
        const navigation = content.getByRole('navigation', {
          name: 'Aide et informations',
          exact: true
        });
        await expect(navigation.locator('[aria-current="page"]')).toHaveAttribute('href', path);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true
        );
        for (const link of await navigation.getByRole('link').all()) {
          const box = await link.boundingBox();
          expect(box!.height).toBeGreaterThanOrEqual(44);
        }
        if (['/conditions', '/confidentialite', '/mentions-legales'].includes(path)) {
          await expect(content.getByRole('note')).toContainText('Contenu provisoire');
        }
        if (path === '/contact') {
          await expect(content.getByRole('link', { name: /Par téléphone/ })).toHaveAttribute(
            'href',
            'tel:+21622000148'
          );
          await expect(content.getByRole('link', { name: /Google Maps/ })).toHaveAttribute(
            'rel',
            'noopener noreferrer'
          );
          await expect(page.locator('iframe')).toHaveCount(0);
        }
        await page.screenshot({ path: info.outputPath(`${path.slice(1)}.png`), fullPage: true });
      }
      expect(errors).toEqual([]);
    });
  }

test('contact handles missing settings and failed requests with retry', async ({ page }) => {
  let fail = true;
  await page.route('**/api/v1/settings', (route) =>
    route.fulfill(
      fail
        ? { status: 503, json: { message: 'Unavailable' } }
        : {
            json: {
              ...settings,
              phone: '',
              whatsapp: '',
              contactEmail: '',
              address: '',
              openingHours: ''
            }
          }
    )
  );
  await page.goto('/contact');
  await expect(page.getByRole('button', { name: 'Réessayer' })).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.getByText(/coordonnées du magasin seront bientôt disponibles/)).toBeVisible();
  await expect(page.locator('.contact-channel')).toHaveCount(0);
});

test('tracking still sends private details by POST and shows errors then results', async ({
  page
}) => {
  let success = false;
  await page.route('**/api/v1/orders/track', async (route) => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().url()).not.toContain('22000148');
    expect(route.request().postDataJSON()).toEqual({
      reference: 'ED-2026-0001',
      phone: '22000148'
    });
    await route.fulfill(
      success
        ? { json: { reference: 'ED-2026-0001', status: 'delivered', history: [] } }
        : { status: 404, json: { message: 'Commande introuvable' } }
    );
  });
  await page.goto('/suivi-commande');
  await page.getByLabel('Référence de commande', { exact: true }).fill('ED-2026-0001');
  await page.getByLabel('Numéro de téléphone', { exact: true }).fill('22000148');
  await page.getByRole('button', { name: 'Afficher le suivi' }).click();
  const feedback = page.getByRole('main').getByRole('alert');
  await expect(feedback).toContainText('Commande introuvable');
  success = true;
  await page.getByRole('button', { name: 'Afficher le suivi' }).click();
  await expect(page.getByRole('region', { name: 'État de votre commande' })).toContainText(
    'Livrée'
  );
  await expect(feedback).toHaveCount(0);
});
