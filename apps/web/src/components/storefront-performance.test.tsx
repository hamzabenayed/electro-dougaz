import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CartProvider, useCart, useCartDrawer } from './cart-context';
import { CatalogCard } from './catalog-card';
import { catalogProducts } from '../lib/catalog';
import { imageFallback, productImageSources } from '../lib/product-images';
import { metricRoute, parseMetric } from '../lib/performance-metrics';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});
it('opening the drawer does not rerender cart-data consumers', () => {
  let renders = 0;
  function Data() {
    useCart();
    renders++;
    return null;
  }
  function Toggle() {
    const { openCart, isOpen } = useCartDrawer();
    return <button onClick={openCart}>{isOpen ? 'open' : 'closed'}</button>;
  }
  render(
    <CartProvider>
      <Data />
      <Toggle />
    </CartProvider>
  );
  const initial = renders;
  fireEvent.click(screen.getByRole('button'));
  expect(screen.getByText('open')).toBeTruthy();
  expect(renders).toBe(initial);
});
it('keeps shopping functional when localStorage is denied', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('denied');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('quota');
  });
  function Item() {
    const { hydrated, add, count } = useCart();
    return (
      <button disabled={!hydrated} onClick={() => add(catalogProducts[0]!)}>
        Count {count}
      </button>
    );
  }
  render(
    <CartProvider>
      <Item />
    </CartProvider>
  );
  fireEvent.click(screen.getByRole('button'));
  expect(screen.getByText('Count 1')).toBeTruthy();
});
it('preserves variant selection for summary-only cards', () => {
  render(
    <CartProvider>
      <CatalogCard product={{ ...catalogProducts[0]!, variants: [], variantCount: 2 }} />
    </CartProvider>
  );
  expect(screen.getByRole('link', { name: 'Choisir' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Ajouter/ })).toBeNull();
});
it('provides responsive image sources and clears srcset on failure', () => {
  const sources = productImageSources('nova', 'image');
  expect(sources.srcSet).toContain('width=96 96w');
  expect(sources.srcSet).toContain('width=1600 1600w');
  const img = document.createElement('img');
  img.srcset = sources.srcSet!;
  imageFallback(img, 'nova');
  expect(img.getAttribute('srcset')).toBeNull();
  expect(img.getAttribute('src')).toBe('/local-images/nova');
});
it('never includes customer identifiers in performance measurements', () => {
  expect(metricRoute('/produits/customer-specific-slug')).toBe('product');
  expect(metricRoute('/admin/commandes/secret')).toBeUndefined();
  const metric = { route: 'checkout', name: 'INP', value: 120.2, device: 'mobile' };
  expect(parseMetric(metric)).toEqual(metric);
  expect(parseMetric({ ...metric, url: '?phone=22334455' })).toBeUndefined();
  expect(parseMetric({ ...metric, route: 'phone=22334455' })).toBeUndefined();
  expect(parseMetric({ ...metric, value: Infinity })).toBeUndefined();
});
