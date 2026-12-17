'use client';
import { useState, type ReactNode } from 'react';
import { apiBaseUrl } from '../lib/api';

/** Decorative photo: the enclosing link already supplies the category's name. */
export function CategoryCover({
  id,
  hasImage,
  eager,
  children
}: Readonly<{
  id: string;
  hasImage: boolean;
  eager: boolean;
  children: ReactNode;
}>) {
  const [failed, setFailed] = useState(false);
  const base = `${apiBaseUrl}/categories/${encodeURIComponent(id)}/cover`;
  return (
    <span className="category-cover" aria-hidden="true">
      {hasImage && !failed ? (
        <img
          ref={(image) => {
            // An SSR image can fail before hydration attaches onError.
            if (image?.complete && image.naturalWidth === 0) setFailed(true);
          }}
          src={`${base}?width=320`}
          srcSet={[96, 320, 640].map((width) => `${base}?width=${width} ${width}w`).join(', ')}
          sizes="(max-width: 760px) calc((100vw - 3rem) / 2), (max-width: 1000px) 30vw, 230px"
          alt=""
          width={320}
          height={200}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          onError={() => setFailed(true)}
        />
      ) : (
        children
      )}
    </span>
  );
}
