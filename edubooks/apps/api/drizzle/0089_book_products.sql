-- Every book is also a product of its own (an individual book), made automatically when an edition is published.
ALTER TABLE products ADD COLUMN IF NOT EXISTS package_id uuid REFERENCES book_packages(id) ON DELETE SET NULL;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS products_package_uq ON products (package_id) WHERE package_id IS NOT NULL;--> statement-breakpoint

-- Products the publisher already made for one book become that book's product (no duplicates).
UPDATE products p SET package_id = x.package_id FROM (
  SELECT DISTINCT ON (e.package_id) e.package_id, pr.id
  FROM products pr JOIN product_versions v ON v.product_id = pr.id JOIN bundle_items b ON b.product_version_id = v.id JOIN book_editions e ON e.id = b.edition_id
  WHERE pr.kind = 'SINGLE' AND pr.package_id IS NULL
  ORDER BY e.package_id, (v.status = 'ACTIVE') DESC, pr.archived, pr.created_at) x
WHERE p.id = x.id AND p.package_id IS NULL AND NOT EXISTS (SELECT 1 FROM products q WHERE q.package_id = x.package_id);--> statement-breakpoint

-- A version nobody ever ordered or licensed may be deleted (e.g. with its book); sold versions stay frozen.
CREATE OR REPLACE FUNCTION product_version_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'DRAFT' AND NOT purging_demo() AND product_version_sold(OLD.id) THEN RAISE EXCEPTION 'Product version % is % and cannot be deleted', OLD.version_no, lower(OLD.status::text); END IF;
    RETURN OLD;
  END IF;
  IF OLD.status <> 'DRAFT' THEN
    IF OLD.status = 'ACTIVE' AND NEW.status = 'RETIRED'
       AND (NEW.price_minor, NEW.currency, NEW.product_id, NEW.version_no) IS NOT DISTINCT FROM (OLD.price_minor, OLD.currency, OLD.product_id, OLD.version_no) THEN
      RETURN NEW;
    END IF;
    -- an active version nobody has bought yet may still change its price
    IF OLD.status = 'ACTIVE' AND NEW.status = 'ACTIVE' AND NOT product_version_sold(OLD.id)
       AND (NEW.product_id, NEW.version_no) IS NOT DISTINCT FROM (OLD.product_id, OLD.version_no) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Product version % is % — its contents and price are frozen. Create a new version instead.', OLD.version_no, lower(OLD.status::text);
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION ensure_book_product(p_pkg uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE pk book_packages%ROWTYPE; pr products%ROWTYPE; last product_versions%ROWTYPE;
        ed uuid; vid uuid; v_sku text; v_cur text; n int := 0;
BEGIN
  SELECT * INTO pk FROM book_packages WHERE id = p_pkg;
  IF NOT FOUND OR pk.status = 'ARCHIVED' THEN RETURN NULL; END IF;
  SELECT id INTO ed FROM book_editions WHERE package_id = p_pkg AND status = 'PUBLISHED' ORDER BY published_at DESC NULLS LAST, created_at DESC LIMIT 1;
  IF ed IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO pr FROM products WHERE package_id = p_pkg;
  IF NOT FOUND THEN
    SELECT coalesce(settings -> 'finance' ->> 'currency', 'AED') INTO v_cur FROM publishers WHERE id = pk.publisher_id;
    v_sku := trim(both '-' from left(upper(regexp_replace(coalesce(nullif(pk.slug, ''), pk.title), '[^A-Za-z0-9._-]+', '-', 'g')), 34));
    IF length(v_sku) < 2 THEN v_sku := 'BOOK-' || left(p_pkg::text, 8); END IF;
    WHILE EXISTS (SELECT 1 FROM products x WHERE x.publisher_id = pk.publisher_id AND lower(x.sku) = lower(v_sku || CASE WHEN n = 0 THEN '' ELSE '-' || n END)) LOOP n := n + 1; END LOOP;
    IF n > 0 THEN v_sku := v_sku || '-' || n; END IF;
    INSERT INTO products (publisher_id, sku, name, kind, grade_id, description, package_id)
      VALUES (pk.publisher_id, v_sku, pk.title, 'SINGLE', pk.grade_id, '', p_pkg) RETURNING * INTO pr;
    INSERT INTO product_versions (publisher_id, product_id, version_no, currency) VALUES (pk.publisher_id, pr.id, 1, coalesce(v_cur, 'AED')) RETURNING id INTO vid;
    INSERT INTO bundle_items (product_version_id, edition_id, publisher_id) VALUES (vid, ed, pk.publisher_id);
    UPDATE product_versions SET status = 'ACTIVE', activated_at = current_date WHERE id = vid;
    RETURN pr.id;
  END IF;
  -- A newer edition was published: offer it in a new version with the same price (licences already sold keep theirs).
  IF pr.kind = 'SINGLE'
     AND NOT EXISTS (SELECT 1 FROM product_versions v JOIN bundle_items b ON b.product_version_id = v.id WHERE v.product_id = pr.id AND v.status = 'ACTIVE' AND b.edition_id = ed)
     AND NOT EXISTS (SELECT 1 FROM product_versions v WHERE v.product_id = pr.id AND v.status = 'DRAFT') THEN
    SELECT * INTO last FROM product_versions WHERE product_id = pr.id ORDER BY version_no DESC LIMIT 1;
    INSERT INTO product_versions (publisher_id, product_id, version_no, price_minor, currency)
      VALUES (pk.publisher_id, pr.id, coalesce(last.version_no, 0) + 1, last.price_minor, coalesce(last.currency, 'AED')) RETURNING id INTO vid;
    INSERT INTO bundle_items (product_version_id, edition_id, publisher_id) VALUES (vid, ed, pk.publisher_id);
    UPDATE product_versions SET status = 'RETIRED' WHERE product_id = pr.id AND status = 'ACTIVE';
    UPDATE product_versions SET status = 'ACTIVE', activated_at = current_date WHERE id = vid;
  END IF;
  RETURN pr.id;
END $$;--> statement-breakpoint

-- Books published before this update get their product now; products of archived books are hidden.
SELECT ensure_book_product(id) FROM book_packages WHERE status <> 'ARCHIVED';--> statement-breakpoint
UPDATE products p SET archived = true FROM book_packages b WHERE p.package_id = b.id AND b.status = 'ARCHIVED';
