import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { expectCatalogDocked, expectFooterReachable } from './support/mobile-layout';

// Exercise the real CSS and the assertions without network or streaming timing.
const styles = ['mobile-navigation.css', 'catalog-browser.css']
  .map((name) => readFileSync(join(__dirname, '../src/app', name), 'utf8'))
  .join('\n');

test.use({ viewport: { width: 320, height: 900 }, hasTouch: true, reducedMotion: 'reduce' });
test.beforeEach(async ({ page }) => {
  await page.setContent(`
    <style>
      * { box-sizing: border-box; }
      html { font-size: 16px; }
      body { margin: 0; overflow-anchor: none; }
      main { height: 1600px; }
      .site-footer { height: 100px; }
      .mobile-buy-bar { position: fixed; height: 48px; width: 100%; }
      ${styles}
    </style>
    <div class="catalog-page">
      <main><form class="catalog-controls" aria-label="Catalogue"></form></main>
      <footer class="site-footer">Visible footer</footer>
    </div>
    <nav class="mobile-bottom-nav"></nav>
    <div class="mobile-buy-bar">Visible purchase bar</div>
    <div hidden><footer class="site-footer">Streamed copy</footer><div class="mobile-buy-bar">Streamed copy</div></div>
  `);
});

test('safe-area checks wait for the expected update, not an old but aligned layout', async ({
  page
}) => {
  await expectCatalogDocked(page, 0);
  await page.evaluate(() => {
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        document.documentElement.style.setProperty('--storefront-safe-bottom', '34px');
      })
    );
  });
  await expectCatalogDocked(page, 34);
});

test('footer remains reachable after content grows beyond an earlier scroll position', async ({
  page
}) => {
  await expectFooterReachable(page, '.catalog-controls');
  const overlap = await page.evaluate(() => {
    document.querySelector('main')!.style.height = '1900px';
    const footer = document.querySelector('.site-footer')!.getBoundingClientRect();
    const bar = document.querySelector('.catalog-controls')!.getBoundingClientRect();
    return footer.bottom - bar.top;
  });
  // Reproduces the stale-scroll condition: simply polling the old position fails.
  expect(overlap).toBeGreaterThan(200);
  await expectFooterReachable(page, '.catalog-controls');
});

test('visible purchase-bar selector ignores a hidden streamed copy but not two visible bars', async ({
  page
}) => {
  await expect(page.locator('.mobile-buy-bar')).toHaveCount(2);
  await expect(page.locator('.mobile-buy-bar:visible')).toHaveCount(1);
  await page.locator('.mobile-buy-bar:visible').scrollIntoViewIfNeeded();
  await page.locator('[hidden]').evaluate((element) => element.removeAttribute('hidden'));
  await expect(page.locator('.mobile-buy-bar:visible')).toHaveCount(2);
});

test('geometry checks still reject a real 34px bar overlap', async ({ page }) => {
  await page.addStyleTag({
    content:
      ':root { --storefront-safe-bottom: 34px; } .catalog-controls { bottom: 68px !important; }'
  });
  await expect(expectCatalogDocked(page, 34, 250)).rejects.toThrow();
});

test('footer checks still reject missing page clearance at the actual document end', async ({
  page
}) => {
  await page.addStyleTag({ content: 'body { padding-bottom: 0 !important; }' });
  await expect(expectFooterReachable(page, '.catalog-controls', 250)).rejects.toThrow();
});
