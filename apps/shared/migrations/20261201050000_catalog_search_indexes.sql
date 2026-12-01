-- Supports case-insensitive substring searches without changing matching semantics.
-- Transactional migrations: schedule on a quiet window for large catalogues (not CONCURRENTLY).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX products_name_search_idx ON products USING gin (name gin_trgm_ops) WHERE status='published';
CREATE INDEX products_description_search_idx ON products USING gin (description gin_trgm_ops) WHERE status='published';
CREATE INDEX categories_name_search_idx ON categories USING gin (name gin_trgm_ops) WHERE is_visible=true;
CREATE INDEX variants_sku_search_idx ON product_variants USING gin (sku gin_trgm_ops) WHERE is_active=true;
CREATE INDEX variants_name_search_idx ON product_variants USING gin (name gin_trgm_ops) WHERE is_active=true;
