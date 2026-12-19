-- Getting started: the first-login tour and the training parts each person has finished.
CREATE TABLE IF NOT EXISTS user_guides (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  publisher_id uuid NOT NULL REFERENCES publishers(id),
  school_id uuid REFERENCES schools(id) ON DELETE CASCADE,
  tour_done_at timestamptz,
  done text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS user_guides_school_idx ON user_guides (school_id);--> statement-breakpoint
ALTER TABLE user_guides ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY user_guides_scope ON user_guides
  USING (publisher_id = app_publisher() AND (user_id = app_user() OR app_is_staff() OR school_id = app_school()))
  WITH CHECK (publisher_id = app_publisher() AND user_id = app_user());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON user_guides TO edubooks_app;
