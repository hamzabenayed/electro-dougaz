// Public storefront links only: never derive shared URLs from location.href,
// tracking forms, request headers, or private admin/order URLs.
const storefrontOrigin = 'https://electro-dougaz.tn';

export function whatsappChatHref(number: unknown, message?: string): string | undefined {
  if (typeof number !== 'string' || !/^[1-9][0-9]{7,14}$/.test(number)) return undefined;
  return `https://wa.me/${number}${message ? `?text=${encodeURIComponent(message)}` : ''}`;
}

export interface ProductWhatsappContext {
  name: string;
  slug: string;
  variantId?: string;
  option?: string;
  sku?: string;
}

export function productWhatsappMessage(product: ProductWhatsappContext, enquiry = true): string {
  const url = new URL(`/produits/${encodeURIComponent(product.slug)}`, storefrontOrigin);
  if (product.variantId) url.searchParams.set('option', product.variantId);
  return [
    enquiry
      ? 'Bonjour Electro Dougaz, je souhaite des informations sur ce produit :'
      : 'Découvrez ce produit chez Electro Dougaz :',
    product.name,
    product.option ? `Option / couleur : ${product.option}` : '',
    product.sku ? `Référence : ${product.sku}` : '',
    url.href
  ]
    .filter(Boolean)
    .join('\n');
}

export function whatsappShareHref(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function orderWhatsappMessage(reference: string): string {
  return `Bonjour Electro Dougaz, j’ai une question concernant ma commande ${reference}.`;
}
