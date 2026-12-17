-- Optional covers leave existing categories/products unchanged. Deleting a selected
-- product image removes only the selection; the storefront resumes automatic choice.
CREATE TABLE category_covers (
  category_id uuid PRIMARY KEY REFERENCES categories(id) ON DELETE CASCADE,
  object_key text,
  product_media_id uuid REFERENCES product_media(id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT category_cover_one_source CHECK (
    (object_key IS NOT NULL AND product_media_id IS NULL) OR
    (object_key IS NULL AND product_media_id IS NOT NULL)
  )
);
CREATE INDEX category_covers_product_media_idx ON category_covers(product_media_id)
  WHERE product_media_id IS NOT NULL;
