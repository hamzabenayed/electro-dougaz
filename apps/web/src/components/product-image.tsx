'use client';
import { productImageSources, imageFallback } from '../lib/product-images';
export function ProductImage({
  slug,
  name,
  imageId,
  eager = false,
  sizes = '(max-width: 600px) 50vw, (max-width: 1000px) 33vw, 320px'
}: Readonly<{ slug: string; name: string; imageId?: string; eager?: boolean; sizes?: string }>) {
  return (
    <img
      {...productImageSources(slug, imageId)}
      sizes={sizes}
      alt={name}
      onError={(event) => imageFallback(event.currentTarget, slug)}
      decoding="async"
      fetchPriority={eager ? 'high' : 'auto'}
      loading={eager ? 'eager' : 'lazy'}
      width={320}
      height={240}
      style={{ width: '100%', height: '100%', maxHeight: 420, objectFit: 'contain' }}
    />
  );
}
