import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AdminCategoryCover } from './admin-category-cover';
import { adminRequest } from '../lib/admin-api';

vi.mock('../lib/admin-api', () => ({ adminRequest: vi.fn() }));
vi.mock('./admin-saved-image', () => ({
  AdminSavedImage: ({ alt }: { alt: string }) => <span>{alt}</span>
}));
const category = { id: 'cat', name: 'Cuisine', slug: 'cuisine', coverSource: 'automatic' as const };
beforeEach(() =>
  vi
    .mocked(adminRequest)
    .mockResolvedValue({ items: [{ id: 'image', productName: 'Four', alt: '' }], hasMore: false })
);
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
function setup(overrides = {}) {
  const onSaved = vi.fn().mockResolvedValue(undefined),
    onBusy = vi.fn();
  render(
    <AdminCategoryCover
      category={{ ...category, ...overrides }}
      disabled={false}
      onSaved={onSaved}
      onBusy={onBusy}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Image de couverture' }));
  return { onSaved, onBusy };
}
it('loads product choices only when opened and saves the selected media id', async () => {
  const { onSaved, onBusy } = setup();
  fireEvent.click(await screen.findByRole('button', { name: 'Choisir Four, photo 1' }));
  await screen.findByText('Couverture enregistrée.');
  expect(adminRequest).toHaveBeenCalledWith('/admin/categories/cat/cover', {
    method: 'PUT',
    body: JSON.stringify({ mediaId: 'image' })
  });
  expect(onSaved).toHaveBeenCalledOnce();
  expect(onBusy.mock.calls).toEqual([[true], [false]]);
});
it('shows unavailable-photo guidance and recovers from failed saves', async () => {
  setup();
  const choice = await screen.findByRole('button', { name: 'Choisir Four, photo 1' });
  vi.mocked(adminRequest).mockRejectedValueOnce(new Error('Serveur indisponible'));
  fireEvent.click(choice);
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Serveur indisponible');
  fireEvent.click(choice);
  expect(await screen.findByText('Couverture enregistrée.')).toBeTruthy();
});
it('resets custom covers without requesting product deletion', async () => {
  setup({ hasCustomCover: true, coverSource: 'upload' });
  fireEvent.click(screen.getByRole('button', { name: 'Utiliser une photo automatique' }));
  await screen.findByText('Sélection automatique rétablie.');
  expect(adminRequest).toHaveBeenCalledWith('/admin/categories/cat/cover', {
    method: 'DELETE',
    body: undefined
  });
});
it('uploads a file and rejects oversized files before any upload request', async () => {
  setup();
  const file = new File(['synthetic'], 'cover.png', { type: 'image/png' });
  fireEvent.change(screen.getByLabelText('Importer une photo'), { target: { files: [file] } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer la photo' }));
  await screen.findByText('Couverture enregistrée.');
  expect(adminRequest).toHaveBeenCalledWith('/admin/categories/cat/cover', {
    method: 'POST',
    body: JSON.stringify({ data: btoa('synthetic'), alt: 'Cuisine' })
  });
  const large = new File(['large'], 'large.png', { type: 'image/png' });
  Object.defineProperty(large, 'size', { value: 6 * 1024 * 1024 });
  fireEvent.change(screen.getByLabelText('Importer une photo'), { target: { files: [large] } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer la photo' }));
  await screen.findByRole('alert');
  expect(
    vi.mocked(adminRequest).mock.calls.filter(([, init]) => init?.method === 'POST')
  ).toHaveLength(1);
});
it('paginates product photos and shows a meaningful empty state', async () => {
  vi.mocked(adminRequest).mockResolvedValueOnce({
    items: [{ id: 'first', productName: 'Four', alt: '' }],
    hasMore: true
  });
  setup();
  vi.mocked(adminRequest).mockResolvedValueOnce({ items: [], hasMore: false });
  fireEvent.click(await screen.findByRole('button', { name: 'Photos suivantes' }));
  await screen.findByText('Aucune photo disponible. Importez une couverture ci-dessus.');
  expect(adminRequest).toHaveBeenCalledWith(
    '/admin/categories/cat/cover-options?offset=24',
    expect.objectContaining({ signal: expect.any(AbortSignal) as AbortSignal })
  );
  fireEvent.click(screen.getByRole('button', { name: 'Photos précédentes' }));
  await waitFor(() =>
    expect(adminRequest).toHaveBeenLastCalledWith(
      '/admin/categories/cat/cover-options?offset=0',
      expect.anything()
    )
  );
});
