-- School exams without a question paper in the app ("marks only": just a total), and exams given online as a test.
ALTER TABLE exams ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'PAPER';--> statement-breakpoint
ALTER TABLE exams ADD COLUMN IF NOT EXISTS total_marks numeric(6,1);--> statement-breakpoint
ALTER TABLE exams ADD COLUMN IF NOT EXISTS assessment_id uuid REFERENCES assessments(id) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE exams DROP CONSTRAINT IF EXISTS exams_mode_ck;--> statement-breakpoint
ALTER TABLE exams ADD CONSTRAINT exams_mode_ck CHECK (mode IN ('PAPER', 'MARKS') AND (total_marks IS NULL OR (total_marks > 0 AND total_marks <= 1000)));--> statement-breakpoint
CREATE INDEX IF NOT EXISTS exams_class_term_idx ON exams (class_id, term);
