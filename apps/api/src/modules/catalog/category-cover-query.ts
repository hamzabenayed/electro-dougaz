// Shared by category listings and image delivery. Only published products in this
// category with an active variant may supply a cover, even for an explicit choice.
// Storage keys are internal and must never be selected into a public JSON response.
export const categoryCoverJoins = `
  LEFT JOIN category_covers cover ON cover.category_id=c.id
  LEFT JOIN LATERAL (
    SELECT m.object_key FROM product_media m JOIN products p ON p.id=m.product_id
    WHERE m.id=cover.product_media_id AND p.category_id=c.id AND p.status='published'
      AND EXISTS(SELECT 1 FROM product_variants v WHERE v.product_id=p.id AND v.is_active)
  ) selected_cover ON true
  LEFT JOIN LATERAL (
    SELECT m.object_key FROM products p JOIN product_media m ON m.product_id=p.id
    WHERE p.category_id=c.id AND p.status='published'
      AND EXISTS(SELECT 1 FROM product_variants v WHERE v.product_id=p.id AND v.is_active)
      AND cover.object_key IS NULL AND selected_cover.object_key IS NULL
    ORDER BY p.created_at,p.id,m.sort_order,m.created_at,m.id LIMIT 1
  ) automatic_cover ON true`;

export const categoryCoverKey =
  'COALESCE(cover.object_key,selected_cover.object_key,automatic_cover.object_key)';

export const categoryCoverSource = `CASE
  WHEN cover.object_key IS NOT NULL THEN 'upload'
  WHEN selected_cover.object_key IS NOT NULL THEN 'product'
  WHEN automatic_cover.object_key IS NOT NULL THEN 'automatic'
  ELSE NULL END`;
