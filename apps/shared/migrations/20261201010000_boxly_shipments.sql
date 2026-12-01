-- One durable creation attempt per order. Ambiguous outcomes are never resent automatically.
CREATE TABLE boxly_shipments (
  order_id uuid PRIMARY KEY REFERENCES orders(id),
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','submitting','created','uncertain')),
  payload jsonb NOT NULL,
  reference text UNIQUE,
  carrier_status text,
  error_code text,
  actor_user_id uuid NOT NULL REFERENCES admin_users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (state <> 'created' OR reference IS NOT NULL)
);
CREATE INDEX boxly_shipments_queue_idx ON boxly_shipments(created_at) WHERE state='queued';
