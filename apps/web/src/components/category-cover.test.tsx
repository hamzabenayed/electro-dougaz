import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { CategoryCover } from './category-cover';

afterEach(cleanup);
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
