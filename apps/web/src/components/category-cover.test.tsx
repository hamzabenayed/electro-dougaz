import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CategoryCover } from './category-cover';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it.each([
  { complete: true, naturalWidth: 0, fallback: true },
  { complete: true, naturalWidth: 320, fallback: false },
  { complete: false, naturalWidth: 0, fallback: false }
])('checks pre-hydration image state: %o', ({ complete, naturalWidth, fallback }) => {
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(complete);
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(naturalWidth);
  const { container, queryByText } = render(
    <CategoryCover id="cat" hasImage eager>
      <span>Fallback</span>
    </CategoryCover>
  );
  expect(container.querySelector('img') === null).toBe(fallback);
  expect(queryByText('Fallback') !== null).toBe(fallback);
});
it('uses responsive thumbnails with stable dimensions and decorative alt text', () => {
  const { container } = render(
    <CategoryCover id="cat" hasImage eager>
      <span>Fallback</span>
    </CategoryCover>
  );
  const image = container.querySelector('img')!;
  expect(image.getAttribute('src')).toContain('/categories/cat/cover?width=320');
  expect(image.getAttribute('srcset')).toContain('width=640 640w');
  expect(image.getAttribute('width')).toBe('320');
  expect(image.getAttribute('height')).toBe('200');
  expect(image.getAttribute('alt')).toBe('');
  expect(image.getAttribute('loading')).toBe('eager');
});
it('replaces failed photos with an icon without making repeated failing requests', () => {
  const { container, getByText } = render(
    <CategoryCover id="cat" hasImage eager={false}>
      <span>Fallback</span>
    </CategoryCover>
  );
  const image = container.querySelector('img')!;
  expect(image.getAttribute('loading')).toBe('lazy');
  fireEvent.error(image);
  expect(container.querySelector('img')).toBeNull();
  expect(getByText('Fallback')).toBeTruthy();
});
it('does not request images for empty categories', () => {
  const { container } = render(
    <CategoryCover id="empty" hasImage={false} eager={false}>
      <span>Fallback</span>
    </CategoryCover>
  );
  expect(container.querySelector('img')).toBeNull();
});
