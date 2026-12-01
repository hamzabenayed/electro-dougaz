import { apiBaseUrl } from './api';

export function productImageSources(slug: string, imageId?: string) {
  const fallback = `/local-images/${encodeURIComponent(slug)}`;
  if (!imageId) return { src: fallback, srcSet: undefined };
  const base = `${apiBaseUrl}/media/${encodeURIComponent(imageId)}`;
  return {
    src: `${base}?width=640`,
    srcSet: [96, 320, 640, 960, 1600].map((width) => `${base}?width=${width} ${width}w`).join(', ')
  };
}

export function imageFallback(image: HTMLImageElement, slug: string) {
  const fallback = `/local-images/${encodeURIComponent(slug)}`;
  image.removeAttribute('srcset');
  if (image.getAttribute('src') !== fallback) image.src = fallback;
}
