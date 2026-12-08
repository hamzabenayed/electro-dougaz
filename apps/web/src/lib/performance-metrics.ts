export const metricRoutes = [
  'home',
  'catalogue',
  'product',
  'promotions',
  'cart',
  'checkout',
  'tracking',
  'information'
] as const;
export const metricNames = ['LCP', 'INP', 'CLS', 'FCP', 'TTFB'] as const;
export function metricRoute(path: string): string | undefined {
  if (path === '/') return 'home';
  if (path === '/recherche' || /^\/categories\/[^/]+$/.test(path)) return 'catalogue';
  if (/^\/produits\/[^/]+$/.test(path)) return 'product';
  return (
    {
      '/promotions': 'promotions',
      '/panier': 'cart',
      '/commande': 'checkout',
      '/suivi-commande': 'tracking',
      '/contact': 'information',
      '/livraison': 'information',
      '/retours': 'information',
      '/garantie': 'information',
      '/conditions': 'information',
      '/confidentialite': 'information',
      '/mentions-legales': 'information'
    } as Record<string, string>
  )[path];
}
export function parseMetric(value: unknown) {
  if (!value || typeof value !== 'object') return;
  const v = value as Record<string, unknown>;
  if (
    Object.keys(v).sort().join(',') !== 'device,name,route,value' ||
    !metricRoutes.includes(v.route as (typeof metricRoutes)[number]) ||
    !metricNames.includes(v.name as (typeof metricNames)[number]) ||
    !['mobile', 'desktop'].includes(String(v.device)) ||
    typeof v.value !== 'number' ||
    !Number.isFinite(v.value) ||
    v.value < 0 ||
    v.value > (v.name === 'CLS' ? 100 : 120000)
  )
    return;
  return {
    route: v.route as string,
    name: v.name as string,
    value: Math.round(v.value * 1000) / 1000,
    device: v.device as string
  };
}
