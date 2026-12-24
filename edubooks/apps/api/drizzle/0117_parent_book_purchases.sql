-- Parents buy books online for their child: the book is given as a one-seat licence of the school.
ALTER TYPE adjustment_kind ADD VALUE IF NOT EXISTS 'PARENT_PURCHASE';--> statement-breakpoint
ALTER TABLE products ADD COLUMN IF NOT EXISTS parent_on boolean NOT NULL DEFAULT false;--> statement-breakpoint
ALTER TABLE products ADD COLUMN IF NOT EXISTS parent_price_cents integer CHECK (parent_price_cents IS NULL OR parent_price_cents BETWEEN 0 AND 100000000);--> statement-breakpoint
ALTER TABLE story_purchases ADD COLUMN IF NOT EXISTS product_id uuid REFERENCES products(id) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE story_purchases ADD COLUMN IF NOT EXISTS product_version_id uuid REFERENCES product_versions(id) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE story_purchases ADD COLUMN IF NOT EXISTS pool_id uuid REFERENCES license_pools(id) ON DELETE SET NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS story_purchases_product_idx ON story_purchases (student_id, product_id) WHERE product_id IS NOT NULL;--> statement-breakpoint

-- Gives the book of a PAID book purchase to the child: a one-seat licence pool for the school's current
-- academic year, the seat assigned to the child and their book access. Only acts on a paid purchase of the
-- caller's publisher, and only once; returns the pool, or NULL when the school has no academic year to put it in.
-- (Licence pools are written by publisher staff only; a card payment is confirmed in the parent's own session.)
CREATE OR REPLACE FUNCTION grant_parent_book(p_purchase uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p record; y record; v_adj uuid; v_pool uuid; v_seat uuid; v_asg uuid;
BEGIN
  SELECT * INTO p FROM story_purchases WHERE id = p_purchase FOR UPDATE;
  IF NOT FOUND OR p.publisher_id IS DISTINCT FROM app_publisher() THEN RAISE EXCEPTION 'Payment not found'; END IF;
  IF p.status <> 'PAID' OR p.product_version_id IS NULL THEN RETURN NULL; END IF;
  IF p.pool_id IS NOT NULL THEN RETURN p.pool_id; END IF;
  SELECT * INTO y FROM academic_years WHERE school_id = p.school_id AND ends_on > current_date
    ORDER BY (starts_on <= current_date) DESC, starts_on LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;
  INSERT INTO license_adjustments (publisher_id, school_id, academic_year_id, product_version_id, seat_type, quantity, kind, reason, valid_until, approved_by)
    VALUES (p.publisher_id, p.school_id, y.id, p.product_version_id, 'STUDENT', 1, 'PARENT_PURCHASE',
      'Bought online by a parent (' || p.reference || ')', y.ends_on::date, p.reviewed_by) RETURNING id INTO v_adj;
  INSERT INTO license_pools (publisher_id, school_id, academic_year_id, product_version_id, seat_type, quantity, adjustment_id, valid_from, valid_until)
    VALUES (p.publisher_id, p.school_id, y.id, p.product_version_id, 'STUDENT', 1, v_adj, LEAST(GREATEST(y.starts_on::date, current_date), (y.ends_on - interval '1 day')::date), y.ends_on::date) RETURNING id INTO v_pool;
  INSERT INTO license_seats (publisher_id, school_id, pool_id, seat_no, status) VALUES (p.publisher_id, p.school_id, v_pool, 1, 'ASSIGNED') RETURNING id INTO v_seat;
  INSERT INTO license_assignments (publisher_id, school_id, pool_id, seat_id, user_id, assigned_by)
    VALUES (p.publisher_id, p.school_id, v_pool, v_seat, p.student_id, p.payer_id) RETURNING id INTO v_asg;
  INSERT INTO access_entitlements (publisher_id, school_id, user_id, edition_id, assignment_id, valid_until)
    SELECT p.publisher_id, p.school_id, p.student_id, b.edition_id, v_asg, y.ends_on::date FROM bundle_items b WHERE b.product_version_id = p.product_version_id
    ON CONFLICT (assignment_id, edition_id) DO NOTHING;
  UPDATE story_purchases SET pool_id = v_pool WHERE id = p.id;
  RETURN v_pool;
END $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION grant_parent_book(uuid) TO edubooks_app;
