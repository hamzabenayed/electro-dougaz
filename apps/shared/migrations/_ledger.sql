-- Deployment bookkeeping only. Explicit manual/baseline mode installs this schema;
-- automated plan/apply modes never silently adopt legacy history.
CREATE TABLE IF NOT EXISTS schema_migrations (
  filename text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now(),
  checksum text
);
ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS checksum text;

-- The runtime role must not be able to rewrite deployment attestations, even
-- when its default privileges grant DML on newly created application tables.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='electro') THEN
    REVOKE ALL ON TABLE schema_migrations FROM electro;
  END IF;
END;
$$;
