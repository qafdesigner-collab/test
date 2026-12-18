-- Story library: extra stories outside any curriculum. The publisher uploads them with their resources,
-- gives them to schools (and grades); a school turns them on for its grades and classes; teachers assign them.
CREATE TABLE IF NOT EXISTS stories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  publisher_id uuid NOT NULL REFERENCES publishers(id),
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 160),
  summary text NOT NULL DEFAULT '' CHECK (char_length(summary) <= 2000),
  language text NOT NULL DEFAULT 'English' CHECK (char_length(language) <= 40),
  level text NOT NULL DEFAULT '' CHECK (char_length(level) <= 60),
  tags text[] NOT NULL DEFAULT '{}',
  emoji text NOT NULL DEFAULT '📖' CHECK (char_length(emoji) <= 16),
  color text NOT NULL DEFAULT '#fef3c7' CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  cover_asset_id uuid REFERENCES digital_assets(id) ON DELETE SET NULL,
  minutes integer CHECK (minutes IS NULL OR minutes BETWEEN 1 AND 600),
  published boolean NOT NULL DEFAULT false,
  -- who may use it: every school of the publisher, or only the schools in story_access
  all_schools boolean NOT NULL DEFAULT false,
  -- the grades it is meant for (empty = any grade)
  grade_ids uuid[] NOT NULL DEFAULT '{}',
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS stories_pub_idx ON stories (publisher_id, updated_at DESC);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS story_resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  publisher_id uuid NOT NULL REFERENCES publishers(id),
  story_id uuid NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  asset_id uuid REFERENCES digital_assets(id) ON DELETE CASCADE,
  game_id uuid REFERENCES game_activities(id) ON DELETE CASCADE,
  -- the story itself (one per story); the others are extra resources
  is_main boolean NOT NULL DEFAULT false,
  -- ALL: teachers and students; TEACHER: teachers only (e.g. a teacher's guide)
  audience text NOT NULL DEFAULT 'ALL' CHECK (audience IN ('ALL', 'TEACHER')),
  sort integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((asset_id IS NULL) <> (game_id IS NULL))
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS story_res_story_idx ON story_resources (story_id, sort);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS story_res_asset_idx ON story_resources (asset_id);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS story_res_main_uq ON story_resources (story_id) WHERE is_main;--> statement-breakpoint
-- the schools a story is given to, and the grades there (empty = the story's own grades)
CREATE TABLE IF NOT EXISTS story_access (
  publisher_id uuid NOT NULL REFERENCES publishers(id),
  story_id uuid NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  grade_ids uuid[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (story_id, school_id)
);--> statement-breakpoint
-- a school turns a story on for one of its grades (all classes, or only some)
CREATE TABLE IF NOT EXISTS school_stories (
  publisher_id uuid NOT NULL REFERENCES publishers(id),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  story_id uuid NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  grade_id uuid NOT NULL REFERENCES grades(id) ON DELETE CASCADE,
  class_ids uuid[] NOT NULL DEFAULT '{}',
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (school_id, story_id, grade_id)
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS story_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  publisher_id uuid NOT NULL REFERENCES publishers(id),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  story_id uuid NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  class_id uuid NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  due_at timestamptz,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS story_assign_uq ON story_assignments (story_id, class_id);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS story_progress (
  publisher_id uuid NOT NULL REFERENCES publishers(id),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  story_id uuid NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  percent integer NOT NULL DEFAULT 0 CHECK (percent BETWEEN 0 AND 100),
  finished_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, story_id)
);--> statement-breakpoint
ALTER TABLE stories ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE story_resources ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- the library is read by every school of the publisher (the service decides which stories each user sees); written by staff
CREATE POLICY stories_read ON stories FOR SELECT USING (publisher_id = app_publisher());--> statement-breakpoint
CREATE POLICY stories_write ON stories FOR ALL USING (publisher_id = app_publisher() AND app_is_staff()) WITH CHECK (publisher_id = app_publisher() AND app_is_staff());--> statement-breakpoint
CREATE POLICY story_resources_read ON story_resources FOR SELECT USING (publisher_id = app_publisher());--> statement-breakpoint
CREATE POLICY story_resources_write ON story_resources FOR ALL USING (publisher_id = app_publisher() AND app_is_staff()) WITH CHECK (publisher_id = app_publisher() AND app_is_staff());--> statement-breakpoint
ALTER TABLE story_access ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY story_access_read ON story_access FOR SELECT USING (publisher_id = app_publisher() AND (app_is_staff() OR school_id = app_school()));--> statement-breakpoint
CREATE POLICY story_access_write ON story_access FOR ALL USING (publisher_id = app_publisher() AND app_is_staff()) WITH CHECK (publisher_id = app_publisher() AND app_is_staff());--> statement-breakpoint
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['school_stories','story_assignments','story_progress'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (publisher_id = app_publisher() AND (app_is_staff() OR school_id = app_school())) '
                   'WITH CHECK (publisher_id = app_publisher() AND school_id = app_school())', t || '_school', t);
  END LOOP;
END $$;--> statement-breakpoint
CREATE POLICY story_progress_own ON story_progress AS RESTRICTIVE
  USING (user_id = app_user() OR NOT EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = app_user() AND r.role = 'STUDENT'));
