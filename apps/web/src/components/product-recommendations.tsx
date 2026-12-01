import { CatalogCard } from './catalog-card';
import { fromApiProduct } from '../lib/catalog';
import type { ApiProduct } from '../lib/api';

export async function ProductRecommendations({
  accessories,
  related,
  slug
}: {
  accessories: Promise<ApiProduct[]>;
  related: Promise<ApiProduct[]>;
  slug: string;
}) {
  const [compatible, category] = await Promise.all([accessories, related]);
  const groups = [
    { title: 'Accessoires compatibles sélectionnés par la boutique', products: compatible },
    {
      title: 'Dans la même catégorie',
      products: category.filter((p) => p.slug !== slug).slice(0, 4)
    }
  ];
  return (
    <>
      {groups
        .filter((group) => group.products.length)
        .map((group) => (
          <section className="recent-products" key={group.title}>
            <h2>{group.title}</h2>
            <div className="product-grid">
              {group.products.map((p) => (
                <CatalogCard key={p.id} product={fromApiProduct(p)} />
              ))}
            </div>
          </section>
        ))}
    </>
  );
}
