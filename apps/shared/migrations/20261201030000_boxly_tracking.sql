-- Durable read-only tracking retries. Never reuse the parcel creation queue.
ALTER TABLE boxly_shipments
  ADD COLUMN tracking_next_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN tracking_claim uuid,
  ADD COLUMN tracking_failures integer NOT NULL DEFAULT 0 CHECK (tracking_failures >= 0),
  ADD COLUMN tracking_error_code text,
  ADD COLUMN carrier_event_at timestamptz;

CREATE INDEX boxly_tracking_due_idx ON boxly_shipments(tracking_next_at, order_id)
  WHERE state='created' AND cancellation_state IS NULL;
