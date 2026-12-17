import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CartProvider, useCart } from './cart-context';
import { ProductPurchase } from './product-purchase';

const navigation = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => navigation }));
const phone = {
  id: 'phone',
  variantId: 'variant',
  slug: 'phone',
  name: 'Téléphone',
  price: 1299,
  stock: 4
};
function CartState() {
  const { lines, total } = useCart();
  return <output data-testid="cart">{JSON.stringify({ lines, total })}</output>;
}
function setup(stock = 4, whatsapp: string | undefined = '21620000000') {
  render(
    <CartProvider>
      <ProductPurchase product={{ ...phone, stock }} whatsapp={whatsapp} />
      <CartState />
    </CartProvider>
  );
}
beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('Product quantity selection', () => {
  it('adds two units and calculates their total', () => {
    setup();
    fireEvent.change(screen.getByLabelText('Quantité'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: /ajouter .* panier/i }));
    expect(screen.getByTestId('cart').textContent).toContain('"quantity":2');
    expect(screen.getByTestId('cart').textContent).toContain('"total":2598');
  });
  it('opens the configured WhatsApp with the selected quantity without changing the cart', () => {
    setup();
    fireEvent.change(screen.getByLabelText('Quantité'), { target: { value: '3' } });
    const link = screen.getByRole<HTMLAnchorElement>('link', {
      name: /acheter maintenant.*WhatsApp/i
    });
    const url = new URL(link.href);
    expect(url.origin).toBe('https://wa.me');
    expect(url.pathname).toBe('/21620000000');
    expect(url.searchParams.get('text')).toContain('je souhaite commander');
    expect(url.searchParams.get('text')).toContain('Quantité demandée : 3');
    expect(url.searchParams.get('text')).toContain(
      'https://electro-dougaz.tn/produits/phone?option=variant'
    );
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
    expect(link.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    link.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(link);
    expect(screen.getByTestId('cart').textContent).toContain('"lines":[]');
    expect(navigation.push).not.toHaveBeenCalled();
  });
  it.each(['', 'javascript:bad', '+21620000000'])(
    'keeps the cart usable when WhatsApp is invalid: %s',
    (number) => {
      setup(4, number);
      expect(screen.queryByRole('link', { name: /acheter maintenant/i })).toBeNull();
      expect(
        screen.getByRole<HTMLButtonElement>('button', { name: /acheter maintenant/i }).disabled
      ).toBe(true);
      expect(screen.getByText(/commande par WhatsApp est momentanément indisponible/)).toBeTruthy();
      expect(
        screen.getByRole<HTMLButtonElement>('button', { name: /ajouter .* panier/i }).disabled
      ).toBe(false);
    }
  );
  it('accounts for existing cart quantities and stops at available stock', () => {
    window.localStorage.setItem(
      'electro-dougaz-cart-v2',
      JSON.stringify([{ ...phone, quantity: 2 }])
    );
    setup();
    expect(screen.getAllByRole('option')).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Quantité'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: /ajouter .* panier/i }));
    expect(screen.getByTestId('cart').textContent).toContain('"quantity":4');
    expect(screen.getByLabelText<HTMLSelectElement>('Quantité').disabled).toBe(true);
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: /acheter maintenant/i }).disabled
    ).toBe(true);
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: /ajouter .* panier/i }).disabled
    ).toBe(true);
  });
  it('limits selection to ten and disables sold-out products', () => {
    setup(20);
    expect(screen.getAllByRole('option')).toHaveLength(10);
    cleanup();
    setup(0);
    expect(screen.getByLabelText<HTMLSelectElement>('Quantité').disabled).toBe(true);
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: /ajouter .* panier/i }).disabled
    ).toBe(true);
  });
});
