-- Sales → Book guide: the last complete introduction the AI wrote for each book, so it opens at once next time.
CREATE TABLE IF NOT EXISTS book_guides (
  package_id uuid PRIMARY KEY REFERENCES book_packages(id) ON DELETE CASCADE,
  publisher_id uuid NOT NULL REFERENCES publishers(id) ON DELETE CASCADE,
  intro jsonb NOT NULL,
  made_by uuid REFERENCES users(id) ON DELETE SET NULL,
  made_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
ALTER TABLE book_guides ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS book_guides_staff ON book_guides;--> statement-breakpoint
CREATE POLICY book_guides_staff ON book_guides USING (publisher_id = app_publisher() AND app_is_staff()) WITH CHECK (publisher_id = app_publisher() AND app_is_staff());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON book_guides TO edubooks_app;
