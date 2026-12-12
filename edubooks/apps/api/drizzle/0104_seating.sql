-- A class teacher for each class (manages the class: students, its teachers, the seating plan) and drag-and-drop seating plans.
ALTER TABLE classes ADD COLUMN IF NOT EXISTS class_teacher_id uuid REFERENCES users(id) ON DELETE SET NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS seating_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  publisher_id uuid NOT NULL REFERENCES publishers(id),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  class_id uuid NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
  name text NOT NULL,
  room jsonb NOT NULL DEFAULT '{"w":80,"h":60}',
  items jsonb NOT NULL DEFAULT '[]',
  seats jsonb NOT NULL DEFAULT '{}',
  is_main boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS seating_plans_class_idx ON seating_plans (class_id);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS seating_plans_main_uq ON seating_plans (class_id) WHERE is_main;--> statement-breakpoint
ALTER TABLE seating_plans ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY seating_plans_school ON seating_plans USING (publisher_id = app_publisher() AND (app_is_staff() OR school_id = app_school())) WITH CHECK (publisher_id = app_publisher() AND school_id = app_school());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON seating_plans TO edubooks_app;
