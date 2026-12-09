import { expect } from '@playwright/test';

const CSS_PIXELS_PER_MM = 96 / 25.4;
const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
const PAGE_MARGIN_MM = 7;
const CUT_CLEARANCE_MM = 2;
const MIN_SLIP_HEIGHT_MM = 134;

export function expectHalfA4SlipBounds(
  bounds: { x: number; y: number; width: number; height: number } | null
) {
  expect(bounds, 'The printable document must be visible').not.toBeNull();
  if (!bounds) throw new Error('Missing printable document bounds');

  // Screen print-media coordinates exclude @page margins. CSS pixels use 96 dpi,
  // independent of the device scale factor. Allow only rounding for width/min-height.
  expect(bounds.x).toBeCloseTo(0, 0);
  expect(bounds.y).toBeCloseTo(0, 0);
  expect(
    Math.abs(bounds.width - (A4_WIDTH_MM - 2 * PAGE_MARGIN_MM) * CSS_PIXELS_PER_MM)
  ).toBeLessThanOrEqual(1);
  expect(bounds.height).toBeGreaterThanOrEqual(MIN_SLIP_HEIGHT_MM * CSS_PIXELS_PER_MM - 1);

  // Font metrics vary by OS. Check the physical cut line, not an exact minimum
  // height: include the top page margin and retain 2 mm before the A4 midpoint.
  const bottomOnPaperMm = PAGE_MARGIN_MM + (bounds.y + bounds.height) / CSS_PIXELS_PER_MM;
  expect(
    bottomOnPaperMm,
    'The slip must end at least 2 mm above the half-A4 cut line'
  ).toBeLessThanOrEqual(A4_HEIGHT_MM / 2 - CUT_CLEARANCE_MM);
}
