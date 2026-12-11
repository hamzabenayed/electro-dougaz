import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

test.use({ hasTouch: true, reducedMotion: 'reduce', actionTimeout: 10_000 });

async function prepareGallery(page: Page, square = false) {
  await page.route('**/api/v1/media/**', (route) => {
    const landscape = route.request().url().includes('image-two');
    const width = square || landscape ? 1200 : 600;
    const height = square || !landscape ? 1200 : 600;
    return route.fulfill({
      contentType: 'image/svg+xml',
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#dbeafe"/><rect x="20" y="20" width="${width - 40}" height="${height - 40}" rx="40" fill="#1e40af"/><circle cx="${width / 2}" cy="${height / 2}" r="100" fill="#fff"/></svg>`
    });
  });
  await page.goto('/produits/smartphone-demo');
  // Next may briefly retain a hidden streamed tree during hydration.
  const gallery = page.locator('.product-gallery:visible');
  await expect(gallery.locator('.gallery-main img')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Photo agrandie' })).toBeHidden();
  await gallery.evaluate((element) => {
    document.body.style.overflow = 'auto';
    const dialog = element.querySelector<HTMLDialogElement>('.gallery-dialog')!;
    // Exercise the same variables used by real device safe-area insets.
    dialog.style.setProperty('--gallery-safe-top', '24px');
    dialog.style.setProperty('--gallery-safe-bottom', '34px');
    dialog.style.setProperty('--gallery-safe-left', '12px');
    dialog.style.setProperty('--gallery-safe-right', '12px');
  });
}

async function assertViewerFits(page: Page, timeout = 5_000) {
  const expectedViewport = page.viewportSize();
  expect(expectedViewport).not.toBeNull();
  const dialog = page.getByRole('dialog', { name: 'Photo agrandie' });
  await expect(dialog).toBeVisible();
  await expect
    .poll(() =>
      dialog
        .locator('img')
        .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)
    )
    .toBe(true);
  // A viewport change can resolve before the dialog's layout updates. Re-read
  // all geometry together on each attempt; never retry a stale measurement.
  await expect(async () => {
    const geometry = await dialog.evaluate((element) => {
      const button = element.querySelector('button')!;
      const img = element.querySelector('img')!;
      const box = element.getBoundingClientRect();
      const close = button.getBoundingClientRect();
      const photo = img.getBoundingClientRect();
      return {
        box: box.toJSON(),
        close: close.toJSON(),
        photo: photo.toJSON(),
        font: getComputedStyle(button).fontSize,
        objectFit: getComputedStyle(img).objectFit,
        overflow:
          element.scrollWidth > element.clientWidth + 1 ||
          element.scrollHeight > element.clientHeight + 1,
        closeReachable: button.contains(
          document.elementFromPoint(close.x + close.width / 2, close.y + close.height / 2)
        ),
        photoReachable:
          document.elementFromPoint(photo.x + photo.width / 2, photo.y + photo.height / 2) === img,
        viewport: { width: innerWidth, height: innerHeight }
      };
    });
    expect(geometry.viewport).toEqual(expectedViewport);
    expect(geometry.box.left).toBeGreaterThanOrEqual(12);
    expect(geometry.box.top).toBeGreaterThanOrEqual(24);
    expect(geometry.box.right).toBeLessThanOrEqual(geometry.viewport.width - 12);
    expect(geometry.box.bottom).toBeLessThanOrEqual(geometry.viewport.height - 34);
    expect(geometry.box.width).toBeGreaterThanOrEqual(Math.min(geometry.viewport.width - 58, 1120));
    expect(geometry.font).toBe('16px');
    expect(geometry.close.height).toBeGreaterThanOrEqual(44);
    expect(geometry.close.right).toBeLessThanOrEqual(geometry.box.right);
    expect(geometry.photo.top).toBeGreaterThan(geometry.close.bottom);
    expect(geometry.photo.bottom).toBeLessThanOrEqual(geometry.box.bottom);
    expect(geometry.photo.height).toBeGreaterThan(100);
    expect(geometry.objectFit).toBe('contain');
    expect(geometry.overflow).toBe(false);
    expect(geometry.closeReachable).toBe(true);
    expect(geometry.photoReachable).toBe(true);
    expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden');
  }).toPass({ timeout, intervals: [50, 100, 250] });
}

for (const viewport of [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 }
]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`photo viewer ${viewport.width}x${viewport.height} ${colorScheme}`, async ({
      page
    }, testInfo) => {
      await page.setViewportSize(viewport);
      await page.emulateMedia({ colorScheme });
      await prepareGallery(page);
      const opener = page.getByRole('button', { name: 'Agrandir la photo du produit' });
      const dialog = page.getByRole('dialog', { name: 'Photo agrandie' });
      for (const photo of [1, 2]) {
        await page.getByRole('button', { name: `Photo ${photo}`, exact: true }).tap();
        // In landscape the large image can extend behind the sticky header;
        // use its visible enlarge label, just as a customer would.
        await opener.locator('span').tap();
        await assertViewerFits(page);
        await expect(dialog.locator('img')).toHaveAttribute(
          'src',
          new RegExp(photo === 1 ? 'image-one' : 'image-two')
        );
        await page.screenshot({ path: testInfo.outputPath(`photo-${photo}.png`) });
        await dialog.getByRole('button', { name: /Fermer/ }).tap();
        await expect(dialog).toBeHidden();
        await expect(opener).toBeFocused();
        await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('auto');
      }
      await opener.locator('span').tap();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();
      await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('auto');
      await opener.locator('span').tap();
      await page.touchscreen.tap(2, 2);
      await expect(dialog).toBeHidden();
      await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('auto');
    });
  }
}

test('open square photo adapts to phone rotation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await prepareGallery(page, true);
  await page.getByRole('button', { name: 'Agrandir la photo du produit' }).locator('span').tap();
  await assertViewerFits(page);
  await page.setViewportSize({ width: 844, height: 390 });
  await assertViewerFits(page);
  await page.setViewportSize({ width: 320, height: 568 });
  await assertViewerFits(page);
});

async function prepareIsolatedGallery(page: Page) {
  // Exercise the production CSS without React hydration or streamed replacements.
  const styles = ['styles.css', 'storefront-features.css']
    .map((name) => readFileSync(join(__dirname, '../src/app', name), 'utf8'))
    .join('\n');
  const photo = `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="blue"/></svg>'
  )}`;
  await page.setViewportSize({ width: 320, height: 568 });
  await page.setContent(`
    <style>${styles}</style>
    <div class="product-detail-visual"><div class="product-gallery">
      <dialog class="gallery-dialog" aria-label="Photo agrandie"
        style="--gallery-safe-top:24px;--gallery-safe-bottom:34px;--gallery-safe-left:12px;--gallery-safe-right:12px">
        <button type="button" class="secondary-button">Fermer</button>
        <img src="${photo}" alt="Fixture photo" width="1200" height="1200" />
      </dialog>
    </div></div>
  `);
  await page.locator('dialog').evaluate((element: HTMLDialogElement) => {
    element.showModal();
    document.body.style.overflow = 'hidden';
  });
  await assertViewerFits(page);
}

async function forceOversizedGallery(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Photo agrandie' });
  await dialog.evaluate((element) => {
    element.style.width = '800px';
    element.style.maxWidth = '800px';
  });
  // Prove the invalid layout exists before asking the shared checker to reject it.
  await expect
    .poll(() => dialog.evaluate((element) => element.getBoundingClientRect().width))
    .toBe(800);
  await expect
    .poll(() => dialog.evaluate((element) => element.getBoundingClientRect().right - innerWidth))
    .toBeGreaterThan(0);
  return dialog;
}

test('viewer bounds reject a verified persistently oversized dialog', async ({ page }) => {
  await prepareIsolatedGallery(page);
  const dialog = await forceOversizedGallery(page);
  await expect(assertViewerFits(page, 500)).rejects.toThrow(/toBeLessThanOrEqual/);
  await expect
    .poll(() => dialog.evaluate((element) => element.getBoundingClientRect().width))
    .toBe(800);
});

test('viewer bounds wait for a verified oversized layout to recover', async ({ page }) => {
  await prepareIsolatedGallery(page);
  const dialog = await forceOversizedGallery(page);
  await dialog.evaluate((element) => {
    // Model an asynchronous layout update, not a sleep in the assertion.
    window.setTimeout(() => {
      element.style.removeProperty('width');
      element.style.removeProperty('max-width');
    }, 150);
  });
  await assertViewerFits(page);
  await expect
    .poll(() => dialog.evaluate((element) => element.getBoundingClientRect().right - innerWidth))
    .toBeLessThanOrEqual(-12);
});

test('viewer bounds reject the old viewport even when its dialog fits', async ({ page }) => {
  await prepareIsolatedGallery(page);
  await page.evaluate(() => {
    // A fitting dialog alone is insufficient if the browser still reports the
    // previous viewport. Its dimensions must match the requested viewport too.
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 321 });
  });
  await expect(assertViewerFits(page, 500)).rejects.toThrow(/toEqual/);
});
