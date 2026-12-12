-- A school's own grading systems (bands of %, grade, label, points) and result formulas that combine exams, homework and attendance.
CREATE TABLE IF NOT EXISTS grading_scales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  publisher_id uuid NOT NULL REFERENCES publishers(id),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  owner_id uuid REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  bands jsonb NOT NULL,
  pass_percent int NOT NULL DEFAULT 40 CHECK (pass_percent BETWEEN 0 AND 100),
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS grading_scales_default_uq ON grading_scales (school_id) WHERE is_default;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS grade_formulas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  publisher_id uuid NOT NULL REFERENCES publishers(id),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  class_id uuid NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  scale_id uuid REFERENCES grading_scales(id) ON DELETE SET NULL,
  name text NOT NULL,
  term text NOT NULL DEFAULT '',
  parts jsonb NOT NULL DEFAULT '[]',
  expression text NOT NULL DEFAULT '',
  options jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED')),
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS grade_formulas_class_idx ON grade_formulas (class_id, status);--> statement-breakpoint
ALTER TABLE exams ADD COLUMN IF NOT EXISTS scale_id uuid REFERENCES grading_scales(id) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE grading_scales ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE grade_formulas ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY grading_scales_school ON grading_scales USING (publisher_id = app_publisher() AND (app_is_staff() OR school_id = app_school())) WITH CHECK (publisher_id = app_publisher() AND school_id = app_school());--> statement-breakpoint
CREATE POLICY grade_formulas_school ON grade_formulas USING (publisher_id = app_publisher() AND (app_is_staff() OR school_id = app_school())) WITH CHECK (publisher_id = app_publisher() AND school_id = app_school());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON grading_scales, grade_formulas TO edubooks_app;
