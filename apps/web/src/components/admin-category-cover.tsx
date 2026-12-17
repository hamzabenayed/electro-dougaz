'use client';
import { useEffect, useState } from 'react';
import { adminRequest } from '../lib/admin-api';
import type { ApiCategory } from '../lib/api';
import { AdminSavedImage } from './admin-saved-image';

interface CoverOptions {
  items: Array<{ id: string; productName: string; alt: string }>;
  hasMore: boolean;
}
const sourceNames = {
  upload: 'Photo importée',
  product: 'Photo choisie',
  automatic: 'Photo automatique'
};

export function AdminCategoryCover({
  category,
  disabled,
  onBusy,
  onSaved
}: Readonly<{
  category: ApiCategory;
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onSaved: () => Promise<void>;
}>) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<CoverOptions>({ items: [], hasMore: false });
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [revision, setRevision] = useState(0);
  const [file, setFile] = useState<File>();
  const [fileKey, setFileKey] = useState(0);
  const path = `/admin/categories/${encodeURIComponent(category.id)}/cover`;

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    adminRequest<CoverOptions>(`${path}-options?offset=${offset}`, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setOptions(result);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted)
          setError(reason instanceof Error ? reason.message : 'Chargement impossible');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open, offset, path]);

  async function save(method: string, mediaId?: string) {
    if (disabled) return;
    setError('');
    setMessage('');
    onBusy(true);
    try {
      let body: string | undefined;
      if (method === 'POST') {
        if (!file || !file.size || file.size > 5 * 1024 * 1024)
          throw new Error('Choisissez une photo JPG, PNG ou WebP de 5 Mo maximum.');
        const data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const data =
              typeof reader.result === 'string' ? reader.result.split(',')[1] : undefined;
            if (data) resolve(data);
            else reject(new Error('Lecture de la photo impossible'));
          };
          reader.onerror = () => reject(new Error('Lecture de la photo impossible'));
          reader.readAsDataURL(file);
        });
        body = JSON.stringify({ data, alt: category.name });
      } else if (method === 'PUT') body = JSON.stringify({ mediaId });
      await adminRequest(path, { method, body });
      await onSaved();
      setRevision((value) => value + 1);
      setFile(undefined);
      setFileKey((value) => value + 1);
      setMessage(
        method === 'DELETE' ? 'Sélection automatique rétablie.' : 'Couverture enregistrée.'
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Modification impossible');
    } finally {
      onBusy(false);
    }
  }

  return (
    <section className="admin-category-cover" aria-label={`Couverture de ${category.name}`}>
      <div className="admin-category-cover-preview">
        {category.coverSource ? (
          <AdminSavedImage
            key={revision}
            categoryId={category.id}
            alt={`Couverture : ${category.name}`}
          />
        ) : (
          <span>Aucune photo</span>
        )}
        <p>{category.coverSource ? sourceNames[category.coverSource] : 'Icône de remplacement'}</p>
      </div>
      <button
        type="button"
        className="admin-secondary-button"
        aria-expanded={open}
        aria-controls={`cover-editor-${category.id}`}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        {open ? 'Fermer les options' : 'Image de couverture'}
      </button>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      {open && (
        <fieldset id={`cover-editor-${category.id}`} disabled={disabled}>
          <legend>Modifier la couverture</legend>
          <label>
            Importer une photo
            <input
              key={fileKey}
              type="file"
              accept="image/jpeg,image/png,image/webp,.jfif"
              onChange={(event) => setFile(event.target.files?.[0])}
            />
          </label>
          <small>JPG, JFIF, PNG ou WebP non animé, 5 Mo maximum.</small>
          <button
            type="button"
            className="admin-primary-button"
            disabled={!file}
            onClick={() => void save('POST')}
          >
            Enregistrer la photo
          </button>
          <h3>Ou choisir une photo de produit</h3>
          <p>Produits publiés de cette catégorie uniquement.</p>
          {loading ? (
            <p role="status">Chargement des photos…</p>
          ) : (
            <>
              {!options.items.length && (
                <p>Aucune photo disponible. Importez une couverture ci-dessus.</p>
              )}
              <div className="category-cover-options">
                {options.items.map((option, index) => (
                  <button
                    key={option.id}
                    type="button"
                    className="category-cover-option"
                    onClick={() => void save('PUT', option.id)}
                    aria-label={`Choisir ${option.productName}, photo ${offset + index + 1}`}
                  >
                    <AdminSavedImage id={option.id} alt="" />
                    <span>{option.productName}</span>
                  </button>
                ))}
              </div>
              <div className="category-cover-pagination">
                {offset > 0 && (
                  <button
                    type="button"
                    className="admin-secondary-button"
                    onClick={() => setOffset(Math.max(0, offset - 24))}
                  >
                    Photos précédentes
                  </button>
                )}
                {options.hasMore && (
                  <button
                    type="button"
                    className="admin-secondary-button"
                    onClick={() => setOffset(offset + 24)}
                  >
                    Photos suivantes
                  </button>
                )}
              </div>
            </>
          )}
          {category.hasCustomCover && (
            <button
              type="button"
              className="admin-secondary-button"
              onClick={() => void save('DELETE')}
            >
              Utiliser une photo automatique
            </button>
          )}
          <small>
            Sans couverture personnalisée, une photo d’un produit publié est utilisée. Sinon, une
            icône reste affichée.
          </small>
        </fieldset>
      )}
    </section>
  );
}
