import { expect, type Locator } from '@playwright/test';

/** Check the tappable card, not decorative section padding or a fixed screen coordinate. */
export async function expectCategoryCardUnobscured(card: Locator, timeout?: number) {
  await expect
    .poll(
      () =>
        card.evaluate((element) => {
          const bars = Array.from(
            document.querySelectorAll<HTMLElement>('.mobile-bottom-nav')
          ).filter(
            (bar) => bar.getClientRects().length && getComputedStyle(bar).visibility !== 'hidden'
          );
          const rect = element.getBoundingClientRect();
          const nav = bars[0]?.getBoundingClientRect();
          return {
            navigationCount: bars.length,
            navigationDocked: !!nav && Math.abs(nav.bottom - innerHeight) <= 1,
            tapTarget: rect.width >= 44 && rect.height >= 44,
            insideViewport: rect.top >= -1 && rect.left >= -1 && rect.right <= innerWidth + 1,
            aboveNavigation: !!nav && rect.bottom <= nav.top + 1
          };
        }),
      { message: 'Category card must be reachable above the docked navigation', timeout }
    )
    .toEqual({
      navigationCount: 1,
      navigationDocked: true,
      tapTarget: true,
      insideViewport: true,
      aboveNavigation: true
    });
}
