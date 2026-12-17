'use client';
import { useEffect, useState } from 'react';
export function AdminSavedImage({
  id,
  categoryId,
  alt
}: {
  id?: string;
  categoryId?: string;
  alt: string;
}) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let active = true,
      objectUrl = '';
    const controller = new AbortController();
    setUrl('');
    const path = categoryId
      ? `/api/admin/categories/${encodeURIComponent(categoryId)}/cover`
      : `/api/admin/media/${encodeURIComponent(id ?? '')}`;
    void fetch(path, {
      signal: controller.signal,
      headers: { 'X-Admin-Request': '1' },
      cache: 'no-store'
    })
      .then((response) => {
        if (!response.ok) throw new Error('Image inaccessible');
        return response.blob();
      })
      .then((blob) => {
        if (active) {
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, categoryId]);
  return url ? (
    <img className="admin-saved-image" src={url} alt={alt} width={96} height={80} />
  ) : (
    <span className="admin-saved-image" aria-label="Photo enregistrée">
      ▧
    </span>
  );
}
