-- The built-in platform courses each publisher has been given, so a course the publisher deletes is not put back
CREATE TABLE IF NOT EXISTS training_builtins (
  publisher_id uuid NOT NULL REFERENCES publishers(id) ON DELETE CASCADE,
  key text NOT NULL,
  installed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (publisher_id, key)
);--> statement-breakpoint
ALTER TABLE training_builtins ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS training_builtins_staff ON training_builtins;--> statement-breakpoint
CREATE POLICY training_builtins_staff ON training_builtins USING (publisher_id = app_publisher() AND app_is_staff()) WITH CHECK (publisher_id = app_publisher() AND app_is_staff());--> statement-breakpoint
GRANT SELECT ON training_builtins TO edubooks_app;
