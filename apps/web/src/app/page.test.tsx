import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, beforeEach, vi } from 'vitest';
import { CartProvider } from '../components/cart-context';
import HomePage from './page';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      Promise.resolve(
        new Response(
          JSON.stringify(
            url.endsWith('/categories')
              ? [{ id: 'cat', name: 'Smartphones', slug: 'smartphones' }]
              : url.includes('promotion=1')
                ? []
                : Array.from({ length: 4 }, (_, index) => ({
                    id: 'p' + index,
                    slug: 'phone-' + index,
                    name: 'Phone ' + index,
                    description: 'Test',
                    category: { name: 'Smartphones', slug: 'smartphones' },
                    variant: {
                      id: 'v' + index,
                      sku: 'SKU' + index,
                      priceMillimes: 100000,
                      stockQuantity: 5
                    }
                  }))
          )
        )
      )
    )
  );
});
afterEach(() => vi.unstubAllGlobals());

async function renderHome() {
  const page = await HomePage();
  return render(<CartProvider>{page}</CartProvider>);
}

describe('HomePage', () => {
  it('identifies the storefront', async () => {
    await renderHome();
    expect(screen.getAllByRole('link', { name: /electro dougaz — accueil/i })).toHaveLength(2);
  });

  it('provides a search-first shopping path and accessible cart actions', async () => {
    await renderHome();
    expect(screen.getAllByRole('combobox')).toHaveLength(2);
    expect(screen.getByRole('link', { name: /découvrir les offres/i })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /ajouter .* au panier/i })).toHaveLength(4);
  });

  it('places live category shortcuts immediately after the search header, before the hero', async () => {
    const { container } = await renderHome();
    const categories = screen.getByRole('region', { name: 'Achetez par catégorie' });
    expect(container.querySelector('header')?.nextElementSibling?.firstElementChild).toBe(
      categories
    );
    expect(categories.nextElementSibling?.classList.contains('hero-section')).toBe(true);
    expect(container.querySelectorAll('#categories')).toHaveLength(1);
    expect(
      within(categories)
        .getByRole('link', { name: /Smartphones/ })
        .getAttribute('href')
    ).toBe('/categories/smartphones');
    expect(
      within(categories).getByRole('link', { name: 'Tous les produits' }).getAttribute('href')
    ).toBe('/recherche');
    expect(container.querySelector('.category-nav')).toBeNull();
  });

  it('keeps complete custom category names and links from the catalogue', async () => {
    vi.mocked(fetch).mockImplementation((url) =>
      Promise.resolve(
        new Response(
          JSON.stringify(
            typeof url === 'string' && url.endsWith('/categories')
              ? [
                  { id: 'heating', name: 'Chauffage et chauffe-eau', slug: 'chauffage' },
                  { id: 'bike', name: 'MOTO & Vélo', slug: 'moto-velo' }
                ]
              : []
          )
        )
      )
    );
    await renderHome();
    const navigation = screen.getByRole('navigation', { name: 'Catégories principales' });
    expect(within(navigation).getAllByRole('link')).toHaveLength(2);
    expect(
      within(navigation)
        .getByRole('link', { name: /Chauffage et chauffe-eau/ })
        .getAttribute('href')
    ).toBe('/categories/chauffage');
    expect(
      within(navigation)
        .getByRole('link', { name: /MOTO & Vélo/ })
        .getAttribute('href')
    ).toBe('/categories/moto-velo');
  });

  it('keeps an all-products route available when no categories exist', async () => {
    vi.mocked(fetch).mockImplementation(() => Promise.resolve(new Response('[]')));
    await renderHome();
    const categories = screen.getByRole('region', { name: 'Achetez par catégorie' });
    expect(within(categories).getByText(/Les catégories seront bientôt disponibles/)).toBeTruthy();
    expect(within(categories).getAllByRole('link')).toHaveLength(1);
  });

  it('updates the accessible cart count when a product is added', async () => {
    await renderHome();
    const [firstAddButton] = screen.getAllByRole('button', { name: /ajouter .* au panier/i });
    if (!firstAddButton) throw new Error('Expected an add-to-cart button');
    fireEvent.click(firstAddButton);
    expect(screen.getAllByRole('button', { name: /panier, 1 article/i }).length).toBeGreaterThan(0);
  });
});
