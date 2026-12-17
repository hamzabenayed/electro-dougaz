import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  whatsappChatHref,
  productWhatsappMessage,
  whatsappShareHref,
  orderWhatsappMessage
} from '../lib/whatsapp';
import { ProductDetail } from './product-detail';
import { CartProvider, useCart } from './cart-context';
import { OrderWhatsappSupport } from './order-whatsapp-support';
import { apiRequest } from '../lib/api';
import type * as ApiModule from '../lib/api';
import { fromApiProduct } from '../lib/catalog';

vi.mock('../lib/api', async (original) => ({
  ...(await original<typeof ApiModule>()),
  apiRequest: vi.fn()
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('./recent-products', () => ({ RecentProducts: () => null }));
vi.mock('./product-gallery', () => ({ ProductGallery: () => null }));
const number = '21620000000';
const black = {
  id: 'black',
  name: 'Noir',
  sku: 'PHONE-BLACK',
  priceMillimes: 50000,
  stockQuantity: 2
};
const product = fromApiProduct({
  id: 'phone',
  slug: 'telephone-demo',
  name: 'Téléphone & écran',
  description: 'Test',
  category: { name: 'Téléphones', slug: 'telephones' },
  variant: black,
  variants: [black, { ...black, id: 'red', name: 'Rouge', sku: 'PHONE-RED', stockQuantity: 0 }]
});
beforeEach(() => {
  vi.mocked(apiRequest).mockResolvedValue({ whatsapp: number });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.clearAllMocks();
});
function CartProbe() {
  return <output data-testid="cart">{JSON.stringify(useCart().lines)}</output>;
}
function setup(whatsapp?: string) {
  return render(
    <CartProvider>
      <ProductDetail product={product} whatsapp={whatsapp} />
      <CartProbe />
    </CartProvider>
  );
}

describe('WhatsApp link boundaries', () => {
  it.each([
    '',
    '+21620000000',
    '216 20000000',
    'javascript:alert(1)',
    '21620000000?text=bad',
    '0123456789',
    undefined,
    21620000000
  ])('rejects malformed shop number %s', (value) => {
    expect(whatsappChatHref(value, 'bonjour')).toBeUndefined();
  });
  it('encodes French, Arabic and reserved characters without injecting URL parameters', () => {
    const message = productWhatsappMessage({
      name: 'Téléphone & هاتف #1',
      slug: 'phone',
      option: 'Bleu & blanc',
      sku: 'A&B',
      variantId: 'blue&admin=1'
    });
    const url = new URL(whatsappChatHref(number, message)!);
    expect(url.origin).toBe('https://wa.me');
    expect(url.searchParams.size).toBe(1);
    expect(url.searchParams.get('text')).toBe(message);
    const shared = new URL(message.split('\n').at(-1)!);
    expect(shared.origin).toBe('https://electro-dougaz.tn');
    expect(shared.pathname).toBe('/produits/phone');
    expect(shared.searchParams.get('option')).toBe('blue&admin=1');
    expect(shared.searchParams.size).toBe(1);
    expect(new URL(whatsappShareHref(message)).pathname).toBe('/');
    expect(orderWhatsappMessage('ED-2026-000001')).toContain('ED-2026-000001');
  });
});

describe('Product WhatsApp actions', () => {
  it('uses the selected option and SKU, including sold-out options, without changing the cart', () => {
    const { container } = setup(number);
    const message = () =>
      new URL(
        screen.getByRole<HTMLAnchorElement>('link', { name: /Poser une question/ }).href
      ).searchParams.get('text');
    expect(message()).toContain('PHONE-BLACK');
    const purchase = screen.getByRole<HTMLAnchorElement>('link', { name: /Acheter maintenant/ });
    expect(new URL(purchase.href).searchParams.get('text')).toContain('PHONE-BLACK');
    expect(new URL(purchase.href).searchParams.get('text')).toContain('Option / couleur : Noir');
    fireEvent.click(screen.getByRole('button', { name: /Rouge/ }));
    expect(message()).toContain('Option / couleur : Rouge');
    expect(message()).toContain('PHONE-RED');
    expect(message()).not.toContain('PHONE-BLACK');
    expect(message()).toContain('option=red');
    expect(screen.queryByRole('link', { name: /Acheter maintenant/ })).toBeNull();
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: /Acheter maintenant/ }).disabled
    ).toBe(true);
    const enquiry = screen.getByRole<HTMLAnchorElement>('link', { name: /Poser une question/ });
    const share = screen.getByRole<HTMLAnchorElement>('link', { name: /Partager sur WhatsApp/ });
    for (const link of [enquiry, share]) {
      expect(link.target).toBe('_blank');
      expect(link.rel).toBe('noopener noreferrer');
      link.addEventListener('click', (event) => event.preventDefault());
      fireEvent.click(link);
    }
    expect(new URL(share.href).searchParams.get('text')).toContain('PHONE-RED');
    expect(new URL(share.href).pathname).toBe('/');
    expect(screen.getByTestId('cart').textContent).toBe('[]');
    expect(apiRequest).not.toHaveBeenCalled();
    expect(container.querySelector('iframe')).toBeNull();
  });
  it.each([undefined, '', 'javascript:bad'])(
    'keeps sharing and a contact fallback when number is %s',
    (value) => {
      setup(value);
      expect(screen.queryByRole('link', { name: /Poser une question/ })).toBeNull();
      expect(screen.getByRole('link', { name: 'Contacter la boutique' }).getAttribute('href')).toBe(
        '/contact'
      );
      expect(screen.getByRole('link', { name: /Partager sur WhatsApp/ })).toBeTruthy();
    }
  );
});

describe('Existing-order WhatsApp support', () => {
  it('only reads public settings and includes the current reference, never tracking credentials', async () => {
    const { rerender } = render(<OrderWhatsappSupport reference="ED-2026-000001" />);
    const link = await screen.findByRole<HTMLAnchorElement>('link', {
      name: /Contacter la boutique sur WhatsApp/
    });
    expect(new URL(link.href).searchParams.get('text')).toBe(
      orderWhatsappMessage('ED-2026-000001')
    );
    expect(apiRequest).toHaveBeenCalledTimes(1);
    expect(vi.mocked(apiRequest).mock.calls[0]?.[0]).toBe('/settings');
    expect(vi.mocked(apiRequest).mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    rerender(<OrderWhatsappSupport reference="ED-2026-000002" />);
    expect(new URL(link.href).searchParams.get('text')).toBe(
      orderWhatsappMessage('ED-2026-000002')
    );
    expect(apiRequest).toHaveBeenCalledTimes(1);
  });
  it('shows loading and aborts the settings request on unmount', () => {
    vi.mocked(apiRequest).mockReturnValue(new Promise(() => {}));
    const { unmount } = render(<OrderWhatsappSupport reference="ED-2026-000001" />);
    expect(screen.getByRole('status').textContent).toContain('Chargement');
    const signal = vi.mocked(apiRequest).mock.calls[0]![1]!.signal!;
    unmount();
    expect(signal.aborted).toBe(true);
  });
  it('keeps a working contact fallback on settings failure without exposing errors', async () => {
    vi.mocked(apiRequest).mockRejectedValue(new Error('private-error-details'));
    render(<OrderWhatsappSupport reference="ED-2026-000001" />);
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toContain('momentanément indisponible')
    );
    expect(screen.queryByText('private-error-details')).toBeNull();
    expect(screen.queryByRole('link', { name: /sur WhatsApp/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'Contacter la boutique' }).getAttribute('href')).toBe(
      '/contact'
    );
  });
  it('does not render an invalid or missing shop number', async () => {
    vi.mocked(apiRequest).mockResolvedValue({ whatsapp: 'javascript:bad' });
    render(<OrderWhatsappSupport reference="ED-2026-000001" />);
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(screen.queryByRole('link', { name: /sur WhatsApp/ })).toBeNull();
  });
});
