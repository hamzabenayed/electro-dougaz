import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { CatalogBrowser } from './catalog-browser';

const api = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../lib/api', () => ({ apiRequest: api.request }));
vi.mock('./page-shell', () => ({
  PageShell: ({ children }: { children: ReactNode }) => <main>{children}</main>
}));
vi.mock('./catalog-card', () => ({ CatalogCard: () => null }));

beforeEach(() => {
  api.request.mockImplementation((url: string) =>
    Promise.resolve(
      url === '/categories'
        ? [
            { id: 'phones', slug: 'smartphones', name: 'Smartphones' },
            { id: 'hidden', slug: 'hidden', name: 'Hidden category', isVisible: false }
          ]
        : []
    )
  );
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it.each([undefined, 'invalid', ['newest', 'price_desc']])(
  'defaults to cheapest first for absent/invalid sort %s',
  async (sort) => {
    render(await CatalogBrowser({ params: { sort } }));
    expect(api.request).toHaveBeenCalledWith(expect.stringContaining('sort=price_asc'));
    expect(screen.getByLabelText<HTMLSelectElement>('Trier par').value).toBe('price_asc');
  }
);

it.each(['newest', 'price_asc', 'price_desc'])(
  'preserves the customer sort choice %s',
  async (sort) => {
    render(await CatalogBrowser({ params: { sort, page: '2' } }));
    expect(api.request).toHaveBeenCalledWith(expect.stringContaining(`sort=${sort}`));
    expect(screen.getByLabelText<HTMLSelectElement>('Trier par').value).toBe(sort);
  }
);

it('preserves search and filters but drops pagination when changing category', async () => {
  render(
    await CatalogBrowser({
      params: {
        q: 'TV & audio',
        min: '10',
        max: '900',
        available: '1',
        sort: 'price_asc',
        page: '3'
      }
    })
  );
  const link = screen.getByRole('link', { name: 'Smartphones' });
  const url = new URL(link.getAttribute('href')!, 'http://localhost');
  expect(url.pathname).toBe('/categories/smartphones');
  expect(Object.fromEntries(url.searchParams)).toEqual({
    q: 'TV & audio',
    min: '10',
    max: '900',
    available: '1',
    sort: 'price_asc'
  });
  expect(screen.queryByRole('link', { name: 'Hidden category' })).toBeNull();
  expect(api.request).toHaveBeenCalledWith(expect.stringContaining('minPrice=10000'));
  expect(api.request).toHaveBeenCalledWith(expect.stringContaining('offset=48'));
});

it('keeps category-bound search and offers a link back to all products', async () => {
  const { container } = render(
    await CatalogBrowser({ category: 'smartphones', params: { q: 'demo', available: '1' } })
  );
  expect(container.querySelector('form')!.getAttribute('action')).toBe('/categories/smartphones');
  expect(screen.getByRole('link', { name: 'Smartphones' }).getAttribute('aria-current')).toBe(
    'page'
  );
  expect(screen.getByRole('link', { name: 'Tous les produits' }).getAttribute('href')).toBe(
    '/recherche?q=demo&available=1'
  );
});

it('keeps promotion scope when navigating between category chips', async () => {
  render(await CatalogBrowser({ promotions: true, params: {} }));
  expect(screen.getByRole('link', { name: 'Smartphones' }).getAttribute('href')).toBe(
    '/categories/smartphones?promotion=1'
  );
});

it('exposes invalid price ranges without requesting products', async () => {
  const { container } = render(await CatalogBrowser({ params: { min: '900', max: '10' } }));
  expect(screen.getByRole('alert')).toBeTruthy();
  expect(container.querySelector('details')!.open).toBe(true);
  expect(api.request).toHaveBeenCalledTimes(1);
  expect(api.request).toHaveBeenCalledWith('/categories');
});

it('keeps an actionable error state when the product API is unavailable', async () => {
  api.request.mockRejectedValue(new Error('unavailable'));
  render(await CatalogBrowser({ params: {} }));
  expect(
    screen.getByRole('heading', { name: 'Catalogue temporairement indisponible' })
  ).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Réessayer' }).getAttribute('href')).toBe('/recherche');
});
