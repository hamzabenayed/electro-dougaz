export const apiBaseUrl =
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, '') ?? 'http://localhost:4000/api/v1';

export interface ApiCategory {
  coverSource?: 'upload' | 'product' | 'automatic' | null;
  hasCustomCover?: boolean;
  isVisible?: boolean;
  productCount?: number;
  id: string;
  name: string;
  slug: string;
}
export interface ApiProduct {
  variantCount?: number;
  promotionStartsAt?: string | null;
  promotionEndsAt?: string | null;
  images?: Array<{ id: string; alt: string }>;
  specifications?: Array<{ label: string; value: string }>;
  warranty?: string;
  variants?: ApiProduct['variant'][];
  id: string;
  name: string;
  slug: string;
  description: string;
  status: 'draft' | 'published';
  category: { id: string; name: string; slug: string };
  variant: {
    id: string;
    sku: string;
    name: string;
    priceMillimes: number;
    compareAtPriceMillimes?: number | null;
    stockQuantity: number;
    lowStockThreshold: number;
  };
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
  }
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const base =
    typeof window === 'undefined' ? (process.env.API_INTERNAL_BASE_URL ?? apiBaseUrl) : apiBaseUrl;
  const headers = new Headers(init.headers);
  const admin = typeof window !== 'undefined' && path.startsWith('/admin/');
  if (admin) {
    headers.delete('Authorization');
    headers.set('X-Admin-Request', '1');
  }
  // Callers serialize JSON themselves. Empty requests must not advertise a JSON body;
  // FormData/Blob bodies must retain their native content type (and multipart boundary).
  if (typeof init.body === 'string' && init.body.length > 0 && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const controller = new AbortController();
  const cancelled = () => controller.abort(init.signal?.reason);
  if (init.signal?.aborted) cancelled();
  else init.signal?.addEventListener('abort', cancelled, { once: true });
  // No automatic mutation retries: an interrupted checkout may already have succeeded.
  const timeout = setTimeout(
    () => controller.abort(new Error('La requête a pris trop de temps. Veuillez réessayer.')),
    15000
  );
  const publicRead =
    (init.method ?? 'GET').toUpperCase() === 'GET' &&
    !headers.has('Authorization') &&
    /^\/(categories|products)(?:\/[^?]*)?(?:\?|$)/.test(path);
  try {
    const response = await fetch(admin ? `/api${path}` : `${base}${path}`, {
      cache: typeof window !== 'undefined' && publicRead ? 'no-cache' : 'no-store',
      ...init,
      signal: controller.signal,
      headers
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as {
        message?: string | string[];
      } | null;
      const message = Array.isArray(body?.message) ? body.message.join(', ') : body?.message;
      throw new ApiError(message || `La requête a échoué (${response.status}).`, response.status);
    }
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  } finally {
    clearTimeout(timeout);
    init.signal?.removeEventListener('abort', cancelled);
  }
}

const millimesFormatter = new Intl.NumberFormat('fr-TN', {
  minimumFractionDigits: 3,
  maximumFractionDigits: 3
});
export function formatMillimes(value: number): string {
  return millimesFormatter.format(value / 1000);
}

export function toSlug(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}
