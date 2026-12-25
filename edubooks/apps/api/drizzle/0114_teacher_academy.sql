-- Teacher Professional Development Academy (for teachers only).
-- Library courses belong to the publisher (school_id IS NULL). A school admin can hide a library course for their school,
-- copy it to edit, or make the school's own courses (school_id = the school). New content always starts as DRAFT.
-- Only new tables: nothing existing is changed. Every statement can run again safely.
CREATE TABLE IF NOT EXISTS academy_settings (
  publisher_id uuid PRIMARY KEY REFERENCES publishers(id) ON DELETE CASCADE,
  academy_name text NOT NULL DEFAULT 'Teacher Professional Development Academy',
  pass_mark int NOT NULL DEFAULT 70 CHECK (pass_mark BETWEEN 1 AND 100),
  cert_title text NOT NULL DEFAULT 'Certificate of Completion',
  cert_line text NOT NULL DEFAULT 'has successfully completed the professional development course',
  cert_note text NOT NULL DEFAULT 'This certificate records completion of an internal professional development course. It is not a government approval or an accredited qualification.',
  signer1_name text NOT NULL DEFAULT '',
  signer1_title text NOT NULL DEFAULT 'Academy Director',
  signer2_name text NOT NULL DEFAULT '',
  signer2_title text NOT NULL DEFAULT 'Head of School',
  removed_codes text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS academy_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  publisher_id uuid NOT NULL REFERENCES publishers(id) ON DELETE CASCADE,
  school_id uuid REFERENCES schools(id) ON DELETE CASCADE,
  owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
  name text NOT NULL,
  mime text NOT NULL,
  size int NOT NULL,
  data bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS academy_courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  publisher_id uuid NOT NULL REFERENCES publishers(id) ON DELETE CASCADE,
  school_id uuid REFERENCES schools(id) ON DELETE CASCADE,
  built_in boolean NOT NULL DEFAULT false,
  copied_from uuid REFERENCES academy_courses(id) ON DELETE SET NULL,
  code text NOT NULL,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  level int NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 3),
  difficulty text NOT NULL DEFAULT 'BEGINNER' CHECK (difficulty IN ('BEGINNER', 'INTERMEDIATE', 'ADVANCED')),
  audience text NOT NULL DEFAULT '',
  roles text[] NOT NULL DEFAULT '{}',
  stages text[] NOT NULL DEFAULT '{}',
  goals text[] NOT NULL DEFAULT '{}',
  hours numeric(5,1) NOT NULL DEFAULT 1 CHECK (hours > 0 AND hours <= 500),
  outcomes jsonb NOT NULL DEFAULT '[]',
  prerequisites jsonb NOT NULL DEFAULT '[]',
  mandatory boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
  mode text NOT NULL DEFAULT 'SEQUENTIAL' CHECK (mode IN ('SEQUENTIAL', 'FLEXIBLE')),
  pass_mark int CHECK (pass_mark BETWEEN 1 AND 100),
  lang text NOT NULL DEFAULT 'en',
  color text NOT NULL DEFAULT '#4f46e5',
  icon text NOT NULL DEFAULT 'GraduationCap',
  thumb_file_id uuid REFERENCES academy_files(id) ON DELETE SET NULL,
  assignment jsonb NOT NULL DEFAULT '{}',
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  sort int NOT NULL DEFAULT 0,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS academy_courses_code_uq ON academy_courses (publisher_id, coalesce(school_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(code));--> statement-breakpoint
CREATE INDEX IF NOT EXISTS academy_courses_school_idx ON academy_courses (publisher_id, school_id, status);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS academy_modules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  publisher_id uuid NOT NULL REFERENCES publishers(id) ON DELETE CASCADE,
  school_id uuid REFERENCES schools(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES academy_courses(id) ON DELETE CASCADE,
  sort int NOT NULL DEFAULT 0,
  title text NOT NULL,
  intro text NOT NULL DEFAULT '',
  objectives jsonb NOT NULL DEFAULT '[]',
  case_study text NOT NULL DEFAULT '',
  activity text NOT NULL DEFAULT '',
  worksheet jsonb NOT NULL DEFAULT '{}',
  journal jsonb NOT NULL DEFAULT '[]',
  summary text NOT NULL DEFAULT ''
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS academy_modules_course_idx ON academy_modules (course_id, sort);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS academy_lessons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  publisher_id uuid NOT NULL REFERENCES publishers(id) ON DELETE CASCADE,
  school_id uuid REFERENCES schools(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES academy_courses(id) ON DELETE CASCADE,
  module_id uuid NOT NULL REFERENCES academy_modules(id) ON DELETE CASCADE,
  sort int NOT NULL DEFAULT 0,
  title text NOT NULL,
  kind text NOT NULL DEFAULT 'TEXT' CHECK (kind IN ('TEXT', 'VIDEO', 'PDF', 'PPT', 'LINK')),
  body text NOT NULL DEFAULT '',
  example text NOT NULL DEFAULT '',
  strategies jsonb NOT NULL DEFAULT '[]',
  url text,
  file_id uuid REFERENCES academy_files(id) ON DELETE SET NULL,
  minutes int NOT NULL DEFAULT 10 CHECK (minutes BETWEEN 1 AND 600)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS academy_lessons_module_idx ON academy_lessons (module_id, sort);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS academy_lessons_course_idx ON academy_lessons (course_id);--> statement-breakpoint

-- module_id NULL = a question of the course's final assessment
CREATE TABLE IF NOT EXISTS academy_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  publisher_id uuid NOT NULL REFERENCES publishers(id) ON DELETE CASCADE,
  school_id uuid REFERENCES schools(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES academy_courses(id) ON DELETE CASCADE,
  module_id uuid REFERENCES academy_modules(id) ON DELETE CASCADE,
  sort int NOT NULL DEFAULT 0,
  kind text NOT NULL CHECK (kind IN ('MCQ', 'TF', 'MULTI', 'MATCH', 'SCENARIO', 'WRITTEN')),
  prompt text NOT NULL,
  options jsonb NOT NULL DEFAULT '[]',
  answer jsonb NOT NULL DEFAULT 'null',
  explanation text NOT NULL DEFAULT '',
  points int NOT NULL DEFAULT 1 CHECK (points BETWEEN 1 AND 20)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS academy_questions_course_idx ON academy_questions (course_id, module_id, sort);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS academy_school_hidden (
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES academy_courses(id) ON DELETE CASCADE,
  publisher_id uuid NOT NULL REFERENCES publishers(id) ON DELETE CASCADE,
  PRIMARY KEY (school_id, course_id)
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS academy_profiles (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  publisher_id uuid NOT NULL REFERENCES publishers(id) ON DELETE CASCADE,
  school_id uuid REFERENCES schools(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT '',
  stage text NOT NULL DEFAULT '',
  department text NOT NULL DEFAULT '',
  goals text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS academy_assign_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  publisher_id uuid NOT NULL REFERENCES publishers(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES academy_courses(id) ON DELETE CASCADE,
  target text NOT NULL CHECK (target IN ('ALL', 'DEPARTMENT', 'USER')),
  target_value text NOT NULL DEFAULT '',
  mandatory boolean NOT NULL DEFAULT true,
  due_on date,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS academy_assign_uq ON academy_assign_rules (school_id, course_id, target, target_value);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS academy_enrolments (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES academy_courses(id) ON DELETE CASCADE,
  publisher_id uuid NOT NULL REFERENCES publishers(id) ON DELETE CASCADE,
  school_id uuid REFERENCES schools(id) ON DELETE CASCADE,
  started_at timestamptz NOT NULL DEFAULT now(),
  last_lesson_id uuid REFERENCES academy_lessons(id) ON DELETE SET NULL,
  last_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  PRIMARY KEY (user_id, course_id)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS academy_enrolments_school_idx ON academy_enrolments (school_id, course_id);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS academy_progress (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id uuid NOT NULL REFERENCES academy_lessons(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES academy_courses(id) ON DELETE CASCADE,
  publisher_id uuid NOT NULL REFERENCES publishers(id) ON DELETE CASCADE,
  school_id uuid REFERENCES schools(id) ON DELETE CASCADE,
  completed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, lesson_id)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS academy_progress_course_idx ON academy_progress (course_id, user_id);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS academy_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES academy_courses(id) ON DELETE CASCADE,
  module_id uuid REFERENCES academy_modules(id) ON DELETE CASCADE,
  publisher_id uuid NOT NULL REFERENCES publishers(id) ON DELETE CASCADE,
  school_id uuid REFERENCES schools(id) ON DELETE CASCADE,
  answers jsonb NOT NULL DEFAULT '{}',
  marks jsonb NOT NULL DEFAULT '{}',
  score int,
  status text NOT NULL CHECK (status IN ('PASSED', 'FAILED', 'PENDING')),
  feedback text NOT NULL DEFAULT '',
  graded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  graded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS academy_attempts_user_idx ON academy_attempts (user_id, course_id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS academy_attempts_school_idx ON academy_attempts (school_id, status);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS academy_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES academy_courses(id) ON DELETE CASCADE,
  publisher_id uuid NOT NULL REFERENCES publishers(id) ON DELETE CASCADE,
  school_id uuid REFERENCES schools(id) ON DELETE CASCADE,
  text text NOT NULL DEFAULT '',
  file_id uuid REFERENCES academy_files(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'SUBMITTED' CHECK (status IN ('SUBMITTED', 'APPROVED', 'REDO')),
  feedback text NOT NULL DEFAULT '',
  graded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  graded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, course_id)
);--> statement-breakpoint

-- personal notes, bookmarks and journal answers: private to their writer
CREATE TABLE IF NOT EXISTS academy_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  publisher_id uuid NOT NULL REFERENCES publishers(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES academy_courses(id) ON DELETE CASCADE,
  module_id uuid REFERENCES academy_modules(id) ON DELETE CASCADE,
  lesson_id uuid REFERENCES academy_lessons(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('NOTE', 'BOOKMARK', 'JOURNAL')),
  prompt int,
  text text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS academy_notes_user_idx ON academy_notes (user_id, course_id);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS academy_reviews (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES academy_courses(id) ON DELETE CASCADE,
  publisher_id uuid NOT NULL REFERENCES publishers(id) ON DELETE CASCADE,
  school_id uuid REFERENCES schools(id) ON DELETE CASCADE,
  stars int NOT NULL CHECK (stars BETWEEN 1 AND 5),
  text text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, course_id)
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS academy_certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number text NOT NULL UNIQUE,
  publisher_id uuid NOT NULL REFERENCES publishers(id) ON DELETE CASCADE,
  school_id uuid REFERENCES schools(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id uuid REFERENCES academy_courses(id) ON DELETE SET NULL,
  teacher_name text NOT NULL,
  course_title text NOT NULL,
  course_code text NOT NULL,
  hours numeric(5,1) NOT NULL,
  school_name text NOT NULL DEFAULT '',
  score int,
  issued_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  UNIQUE (user_id, course_id)
);--> statement-breakpoint

-- local rules (e.g. a UAE emirate's policy) kept apart from the course content; a school or the publisher writes and verifies them
CREATE TABLE IF NOT EXISTS academy_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  publisher_id uuid NOT NULL REFERENCES publishers(id) ON DELETE CASCADE,
  school_id uuid REFERENCES schools(id) ON DELETE CASCADE,
  region text NOT NULL DEFAULT '',
  topic text NOT NULL DEFAULT '',
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  source text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED')),
  verified_by uuid REFERENCES users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint

-- ---------------------------------------------------------------- row level security
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['academy_settings','academy_files','academy_courses','academy_modules','academy_lessons','academy_questions','academy_school_hidden',
    'academy_profiles','academy_assign_rules','academy_enrolments','academy_progress','academy_attempts','academy_submissions','academy_notes','academy_reviews',
    'academy_certificates','academy_policies'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO edubooks_app', t);
  END LOOP;
END $$;--> statement-breakpoint

DROP POLICY IF EXISTS academy_settings_read ON academy_settings;--> statement-breakpoint
CREATE POLICY academy_settings_read ON academy_settings FOR SELECT USING (publisher_id = app_publisher());--> statement-breakpoint
DROP POLICY IF EXISTS academy_settings_write ON academy_settings;--> statement-breakpoint
CREATE POLICY academy_settings_write ON academy_settings FOR ALL USING (publisher_id = app_publisher() AND app_is_staff()) WITH CHECK (publisher_id = app_publisher() AND app_is_staff());--> statement-breakpoint

-- content: library rows (school_id NULL) are read by everyone of the publisher and written by staff; a school's rows stay in that school
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['academy_files','academy_courses','academy_modules','academy_lessons','academy_questions','academy_policies'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_read', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT USING (publisher_id = app_publisher() AND (app_is_staff() OR school_id IS NULL OR school_id = app_school()))', t || '_read', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_write', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR ALL USING (publisher_id = app_publisher() AND ((school_id IS NULL AND app_is_staff()) OR school_id = app_school())) WITH CHECK (publisher_id = app_publisher() AND ((school_id IS NULL AND app_is_staff()) OR school_id = app_school()))', t || '_write', t);
  END LOOP;
END $$;--> statement-breakpoint
-- a teacher's own uploads (assignment files) have no school-wide reach beyond their school
DROP POLICY IF EXISTS academy_files_own ON academy_files;--> statement-breakpoint
CREATE POLICY academy_files_own ON academy_files FOR INSERT WITH CHECK (publisher_id = app_publisher() AND owner_id = app_user());--> statement-breakpoint

-- per-person rows: the person, their school and the publisher's staff
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['academy_school_hidden','academy_profiles','academy_assign_rules','academy_enrolments','academy_progress','academy_attempts',
    'academy_submissions','academy_reviews','academy_certificates'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_rw', t);
    IF t IN ('academy_school_hidden', 'academy_assign_rules') THEN
      EXECUTE format('CREATE POLICY %I ON %I USING (publisher_id = app_publisher() AND (app_is_staff() OR school_id = app_school())) WITH CHECK (publisher_id = app_publisher() AND (app_is_staff() OR school_id = app_school()))', t || '_rw', t);
    ELSE
      EXECUTE format('CREATE POLICY %I ON %I USING (publisher_id = app_publisher() AND (app_is_staff() OR user_id = app_user() OR school_id = app_school())) WITH CHECK (publisher_id = app_publisher() AND (app_is_staff() OR user_id = app_user() OR school_id = app_school()))', t || '_rw', t);
    END IF;
  END LOOP;
END $$;--> statement-breakpoint
DROP POLICY IF EXISTS academy_notes_own ON academy_notes;--> statement-breakpoint
CREATE POLICY academy_notes_own ON academy_notes USING (publisher_id = app_publisher() AND user_id = app_user()) WITH CHECK (publisher_id = app_publisher() AND user_id = app_user());--> statement-breakpoint

-- public certificate check: only what is printed on the certificate, found by its number
CREATE OR REPLACE FUNCTION academy_verify(num text) RETURNS TABLE (number text, teacher_name text, course_title text, course_code text, hours numeric, school_name text, issued_at timestamptz, revoked boolean, academy text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.number, c.teacher_name, c.course_title, c.course_code, c.hours, c.school_name, c.issued_at, c.revoked_at IS NOT NULL,
    coalesce((SELECT s.academy_name FROM academy_settings s WHERE s.publisher_id = c.publisher_id), 'Teacher Professional Development Academy')
  FROM academy_certificates c WHERE upper(c.number) = upper(trim(num)) LIMIT 1
$$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION academy_verify(text) TO edubooks_app;
