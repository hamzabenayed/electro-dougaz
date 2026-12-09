import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CartProvider } from './cart-context';
import { MobileNavigation } from './mobile-navigation';

const navigation = vi.hoisted(() => ({ pathname: '/' }));
vi.mock('next/navigation', () => ({
  usePathname: () => navigation.pathname,
  useRouter: () => ({ push: vi.fn() })
}));
beforeEach(() => {
  navigation.pathname = '/';
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

function renderNavigation() {
  return render(
    <CartProvider>
      <MobileNavigation />
    </CartProvider>
  );
}

describe('shared storefront bottom navigation', () => {
  it.each(['/', '/suivi-commande', '/panier', '/commande', '/contact', '/produits/demo'])(
    'remains available on %s',
    (pathname) => {
      navigation.pathname = pathname;
      renderNavigation();
      expect(screen.getByRole('navigation', { name: 'Navigation mobile' })).toBeTruthy();
      expect(screen.getByRole('link', { name: 'Catégories' }).getAttribute('href')).toBe(
        '/#categories'
      );
      expect(screen.getByRole('button', { name: 'Panier, 0 articles' })).toBeTruthy();
    }
  );
  it.each(['/admin', '/admin/connexion', '/admin/commandes/123'])(
    'does not duplicate admin navigation on %s',
    (pathname) => {
      navigation.pathname = pathname;
      const { container } = renderNavigation();
      expect(container.querySelector('nav')).toBeNull();
    }
  );
  it('updates the active destination after client navigation', () => {
    const { rerender } = renderNavigation();
    expect(screen.getByRole('link', { name: 'Accueil' }).getAttribute('aria-current')).toBe('page');
    navigation.pathname = '/suivi-commande';
    rerender(
      <CartProvider>
        <MobileNavigation />
      </CartProvider>
    );
    expect(screen.getByRole('link', { name: 'Suivi' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Accueil' }).hasAttribute('aria-current')).toBe(false);
  });
  it('keeps the cart drawer interaction and highlights the cart page', () => {
    navigation.pathname = '/panier';
    renderNavigation();
    const cart = screen.getByRole('button', { name: 'Panier, 0 articles' });
    expect(cart.classList.contains('active')).toBe(true);
    fireEvent.click(cart);
    expect(cart.getAttribute('aria-expanded')).toBe('true');
  });
});
