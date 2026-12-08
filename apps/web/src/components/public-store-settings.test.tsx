import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PublicStoreSettings } from './public-store-settings';
import { apiRequest } from '../lib/api';
import type * as ApiModule from '../lib/api';

vi.mock('../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiModule>()),
  apiRequest: vi.fn()
}));
const empty = {
  phone: '',
  whatsapp: '',
  contactEmail: '',
  address: '',
  openingHours: '',
  deliveryMillimes: 8000,
  deliveryEstimate: ''
};
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('Public contact information', () => {
  it('shows a loading state until the real settings arrive', () => {
    vi.mocked(apiRequest).mockReturnValue(new Promise(() => {}));
    render(<PublicStoreSettings />);
    expect(screen.getByRole('status').textContent).toContain('Chargement');
    expect(screen.queryByRole('link')).toBeNull();
  });
  it('uses configured contact channels and does not load an embedded map', async () => {
    vi.mocked(apiRequest).mockResolvedValue({
      ...empty,
      phone: '+216 22 000 148',
      whatsapp: '21622000148',
      contactEmail: 'boutique@example.test',
      address: '10 rue de test\nTunis',
      openingHours: 'Lundi : 9h–17h'
    });
    const { container } = render(<PublicStoreSettings />);
    expect((await screen.findByRole('link', { name: /Par téléphone/ })).getAttribute('href')).toBe(
      'tel:+21622000148'
    );
    expect(screen.getByRole('link', { name: /WhatsApp/ }).getAttribute('href')).toBe(
      'https://wa.me/21622000148'
    );
    expect(screen.getByRole('link', { name: /Par e-mail/ }).getAttribute('href')).toBe(
      'mailto:boutique%40example.test'
    );
    expect(screen.getByRole('link', { name: /Google Maps/ }).getAttribute('href')).toContain(
      'query=10%20rue%20de%20test%0ATunis'
    );
    expect(screen.getByText('Lundi : 9h–17h')).toBeTruthy();
    expect(container.querySelector('iframe')).toBeNull();
  });
  it('does not invent missing contact details or render invalid links', async () => {
    vi.mocked(apiRequest).mockResolvedValue({
      ...empty,
      phone: 'bad',
      whatsapp: 'javascript:bad',
      contactEmail: 'invalid'
    });
    render(<PublicStoreSettings />);
    await screen.findByText(/coordonnées du magasin seront bientôt disponibles/);
    expect(screen.queryByRole('link')).toBeNull();
  });
  it('lets customers retry after a settings error', async () => {
    vi.mocked(apiRequest).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(empty);
    render(<PublicStoreSettings />);
    fireEvent.click(await screen.findByRole('button', { name: 'Réessayer' }));
    await screen.findByText(/coordonnées du magasin seront bientôt disponibles/);
    expect(apiRequest).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: 'Réessayer' })).toBeNull();
  });
  it('shows the configured delivery fee without inventing an estimate', async () => {
    vi.mocked(apiRequest).mockResolvedValue(empty);
    render(<PublicStoreSettings delivery />);
    await screen.findByText('8,000 DT');
    expect(screen.getByText('À confirmer avec la boutique')).toBeTruthy();
  });
});
