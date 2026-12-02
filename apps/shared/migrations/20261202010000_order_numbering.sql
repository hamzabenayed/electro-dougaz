-- Counters are transactional: failed checkouts do not consume a number.
-- Existing references stay unchanged, including historic random references.
CREATE TABLE order_number_counters (
  year integer PRIMARY KEY CHECK (year BETWEEN 2000 AND 9999),
  last_number bigint NOT NULL CHECK (last_number > 0)
);

-- Use the transaction timestamp, matching orders.created_at even across midnight.
CREATE FUNCTION next_order_reference(at_time timestamptz DEFAULT CURRENT_TIMESTAMP)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  order_year integer := EXTRACT(YEAR FROM at_time AT TIME ZONE 'Africa/Tunis');
  allocated bigint;
BEGIN
  INSERT INTO order_number_counters(year, last_number) VALUES (order_year, 1)
  ON CONFLICT (year) DO UPDATE
    SET last_number = order_number_counters.last_number + 1
  RETURNING last_number INTO allocated;
  RETURN 'ED-' || order_year || '-' ||
    lpad(allocated::text, greatest(6, length(allocated::text)), '0');
END;
$$;
