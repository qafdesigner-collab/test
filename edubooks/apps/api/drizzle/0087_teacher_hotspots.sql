-- Teachers add their own elements on book pages (read aloud, colouring, tracing, matching game…) for their own classes.
-- A teacher's element belongs to the teacher's school: only the teacher and the students of the chosen classes see it.
ALTER TABLE page_hotspots ADD COLUMN IF NOT EXISTS school_id uuid REFERENCES schools(id) ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE page_hotspots ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES users(id) ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE page_hotspots ADD COLUMN IF NOT EXISTS class_ids uuid[];--> statement-breakpoint
CREATE INDEX IF NOT EXISTS page_hotspots_school_idx ON page_hotspots (school_id, component_id) WHERE school_id IS NOT NULL;--> statement-breakpoint
DROP POLICY IF EXISTS page_hotspots_read ON page_hotspots;--> statement-breakpoint
CREATE POLICY page_hotspots_read ON page_hotspots FOR SELECT
  USING (publisher_id = app_publisher() AND (school_id IS NULL OR school_id = app_school()));--> statement-breakpoint
DROP POLICY IF EXISTS page_hotspots_write ON page_hotspots;--> statement-breakpoint
CREATE POLICY page_hotspots_write ON page_hotspots FOR ALL
  USING (publisher_id = app_publisher() AND ((school_id IS NULL AND app_is_staff()) OR (school_id = app_school() AND owner_id = app_user())))
  WITH CHECK (publisher_id = app_publisher() AND ((school_id IS NULL AND app_is_staff()) OR (school_id = app_school() AND owner_id = app_user())));
