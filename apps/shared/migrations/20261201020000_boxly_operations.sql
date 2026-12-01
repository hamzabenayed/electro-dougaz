-- Keep transmission, carrier tracking and cancellation separate from stock/payment state.
ALTER TABLE boxly_shipments
  ADD COLUMN tracking jsonb,
  ADD COLUMN synced_at timestamptz,
  ADD COLUMN cancellation_state text CHECK (cancellation_state IN ('requested','confirmed','uncertain')),
  ADD COLUMN cancellation_actor_id uuid REFERENCES admin_users(id),
  ADD COLUMN cancellation_requested_at timestamptz;
