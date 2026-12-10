import { expect, type Page } from '@playwright/test';

/** Read related boxes in one browser task, not across separate protocol calls. */
export async function expectCatalogDocked(page: Page, safeBottom: number, timeout?: number) {
  await expect
    .poll(
      () =>
        page.evaluate((inset) => {
          const visible = (selector: string) =>
            Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(
              (element) =>
                element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden'
            );
          const bars = visible('.catalog-controls');
          const navs = visible('.mobile-bottom-nav');
          const bar = bars[0]?.getBoundingClientRect();
          const nav = navs[0]?.getBoundingClientRect();
          const baseHeight = 4.25 * parseFloat(getComputedStyle(document.documentElement).fontSize);
          const near = (actual: number | undefined, expected: number) =>
            actual !== undefined && Math.abs(actual - expected) < 0.5;
          return {
            controlsCount: bars.length,
            navigationCount: navs.length,
            navigationHeight: near(nav?.height, baseHeight + inset),
            navigationDocked: near(nav?.bottom, innerHeight),
            controlsDocked: near(bar?.bottom, nav?.top ?? NaN),
            fullWidth:
              near(bar?.left, 0) &&
              near(bar?.width, innerWidth) &&
              near(nav?.left, 0) &&
              near(nav?.width, innerWidth),
            pageClearance: near(
              parseFloat(getComputedStyle(document.body).paddingBottom),
              baseHeight * 2 + inset
            )
          };
        }, safeBottom),
      {
        message:
          'Both catalogue bars must settle at the expected safe-area inset without gaps or overlap',
        timeout
      }
    )
    .toEqual({
      controlsCount: 1,
      navigationCount: 1,
      navigationHeight: true,
      navigationDocked: true,
      controlsDocked: true,
      fullWidth: true,
      pageClearance: true
    });
}

/** Test reachability at the current document end, even if streamed content grows. */
export async function expectFooterReachable(page: Page, overlaySelector: string, timeout?: number) {
  await expect
    .poll(
      () =>
        page.evaluate((selector) => {
          const visible = (query: string) =>
            Array.from(document.querySelectorAll<HTMLElement>(query)).filter(
              (element) =>
                element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden'
            );
          // Recalculate the end on every sample: an earlier scroll can become stale
          // when streaming, fonts or safe-area padding change the document height.
          window.scrollTo({
            top: document.scrollingElement?.scrollHeight ?? document.body.scrollHeight,
            behavior: 'instant'
          });
          const footers = visible('.site-footer');
          const overlays = visible(selector);
          if (footers.length !== 1 || overlays.length !== 1) return -Infinity;
          return (
            overlays[0]!.getBoundingClientRect().top - footers[0]!.getBoundingClientRect().bottom
          );
        }, overlaySelector),
      {
        message: `Footer must be reachable above ${overlaySelector} at the current page end`,
        timeout
      }
    )
    .toBeGreaterThanOrEqual(-1);
}
