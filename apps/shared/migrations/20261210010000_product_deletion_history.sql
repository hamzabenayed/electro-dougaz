-- Retain stock evidence when a never-ordered product is permanently removed.
-- Snapshots are populated by the deletion transaction before the FK is detached.
ALTER TABLE stock_movements
  ADD COLUMN deleted_product_id uuid,
  ADD COLUMN deleted_variant_id uuid,
  ADD COLUMN deleted_product_name text,
  ADD COLUMN deleted_variant_name text,
  ADD COLUMN deleted_sku text,
  ALTER COLUMN variant_id DROP NOT NULL;

ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_variant_id_fkey;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_variant_id_fkey
  FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE SET NULL;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_deleted_identity_check
  CHECK (variant_id IS NOT NULL OR (
    deleted_product_id IS NOT NULL AND deleted_variant_id IS NOT NULL
    AND deleted_product_name IS NOT NULL AND deleted_variant_name IS NOT NULL
    AND deleted_sku IS NOT NULL
  ));

CREATE INDEX order_items_product_id_idx ON order_items(product_id);
CREATE INDEX order_items_variant_id_idx ON order_items(variant_id);
