import { notFound } from 'next/navigation';
import { PageShell } from '../../../components/page-shell';
import { ProductDetail } from '../../../components/product-detail';
import { Suspense } from 'react';
import { ProductRecommendations } from '../../../components/product-recommendations';
import { fromApiProduct } from '../../../lib/catalog';
import { apiRequest, ApiError, type ApiProduct } from '../../../lib/api';
import type { PublicSettings } from '../../../lib/settings';
export const dynamic = 'force-dynamic';
export default async function ProductPage({
  params,
  searchParams
}: Readonly<{ params: Promise<{ slug: string }>; searchParams?: Promise<{ option?: string }> }>) {
  const { slug } = await params;
  const accessories = apiRequest<ApiProduct[]>(
    `/products/${encodeURIComponent(slug)}/accessories`
  ).catch(() => []);
  const [product, settings] = await Promise.all([
    apiRequest<ApiProduct>(`/products/${encodeURIComponent(slug)}`)
      .then(fromApiProduct)
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 404) notFound();
        throw error;
      }),
    apiRequest<PublicSettings>('/settings').catch(() => null)
  ]);
  const selected = (await searchParams)?.option;
  const related = apiRequest<ApiProduct[]>(
    `/products?category=${encodeURIComponent(product.categorySlug)}&available=1&limit=5&view=summary`
  ).catch(() => []);
  if (selected && product.variants?.some((v) => v.id === selected)) product.variantId = selected;
  return (
    <PageShell>
      <nav className="breadcrumbs" aria-label="Fil d’Ariane">
        <a href="/">Accueil</a>
        <span>/</span>
        <a href={`/categories/${product.categorySlug}`}>{product.category}</a>
      </nav>
      <ProductDetail
        product={product}
        deliveryEstimate={settings?.deliveryEstimate}
        whatsapp={settings?.whatsapp}
      />
      <Suspense fallback={<p role="status">Chargement des suggestions…</p>}>
        <ProductRecommendations accessories={accessories} related={related} slug={slug} />
      </Suspense>
    </PageShell>
  );
}
