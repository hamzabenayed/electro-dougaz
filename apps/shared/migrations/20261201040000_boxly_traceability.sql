-- Additive traceability: no financial records or previous tracking snapshots are deleted.
CREATE TABLE boxly_tracking_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES boxly_shipments(order_id),
  reference text NOT NULL,
  status text NOT NULL,
  occurred_at timestamptz NOT NULL,
  observed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(order_id, reference, status, occurred_at)
);
CREATE INDEX boxly_tracking_events_order_idx ON boxly_tracking_events(order_id,occurred_at DESC,id);

ALTER TABLE order_status_history ADD COLUMN source text NOT NULL DEFAULT 'admin'
  CHECK (source IN ('admin','system','boxly'));
-- Existing actor-less entries cannot safely be attributed to a particular integration.
UPDATE order_status_history SET source='system' WHERE actor_user_id IS NULL;
