-- Story packs: one story zip with its parts, puzzles, games, activities and flashcards, in levels.
-- A pack item is a page inside the story's package (package_id + path) or an uploaded file, in a section and a level.
ALTER TABLE story_resources ADD COLUMN IF NOT EXISTS path text CHECK (path IS NULL OR char_length(path) <= 500);--> statement-breakpoint
ALTER TABLE story_resources ADD COLUMN IF NOT EXISTS section text NOT NULL DEFAULT 'RESOURCE'
  CHECK (section IN ('STORY', 'PUZZLE', 'GAME', 'ACTIVITY', 'FLASHCARD', 'WORKSHEET', 'RESOURCE', 'HIDDEN'));--> statement-breakpoint
ALTER TABLE story_resources ADD COLUMN IF NOT EXISTS level integer CHECK (level IS NULL OR level BETWEEN 1 AND 99);--> statement-breakpoint
ALTER TABLE story_resources DROP CONSTRAINT IF EXISTS story_resources_path_check;--> statement-breakpoint
ALTER TABLE story_resources ADD CONSTRAINT story_resources_path_check CHECK (path IS NULL OR package_id IS NOT NULL);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS story_res_pkg_path_idx ON story_resources (package_id, path) WHERE path IS NOT NULL;--> statement-breakpoint
-- the levels of a pack (a story with levels is a pack)
CREATE TABLE IF NOT EXISTS story_levels (
  publisher_id uuid NOT NULL REFERENCES publishers(id),
  story_id uuid NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  n integer NOT NULL CHECK (n BETWEEN 1 AND 99),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  PRIMARY KEY (story_id, n)
);--> statement-breakpoint
-- a teacher's plan for a class: when each level opens, and whether it waits for the level before it
CREATE TABLE IF NOT EXISTS story_level_plans (
  publisher_id uuid NOT NULL REFERENCES publishers(id),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  class_id uuid NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  story_id uuid NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  n integer NOT NULL CHECK (n BETWEEN 1 AND 99),
  opens_at timestamptz,
  after_previous boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (class_id, story_id, n)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS story_level_plans_story_idx ON story_level_plans (story_id);--> statement-breakpoint
-- the pack items a student has done
CREATE TABLE IF NOT EXISTS story_item_progress (
  publisher_id uuid NOT NULL REFERENCES publishers(id),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  story_id uuid NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  resource_id uuid NOT NULL REFERENCES story_resources(id) ON DELETE CASCADE,
  done_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, resource_id)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS story_item_progress_story_idx ON story_item_progress (story_id, user_id);--> statement-breakpoint
ALTER TABLE story_levels ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY story_levels_read ON story_levels FOR SELECT USING (publisher_id = app_publisher());--> statement-breakpoint
CREATE POLICY story_levels_write ON story_levels FOR ALL USING (publisher_id = app_publisher() AND app_is_staff()) WITH CHECK (publisher_id = app_publisher() AND app_is_staff());--> statement-breakpoint
ALTER TABLE story_level_plans ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY story_level_plans_school ON story_level_plans USING (publisher_id = app_publisher() AND (app_is_staff() OR school_id = app_school()))
  WITH CHECK (publisher_id = app_publisher() AND school_id = app_school());--> statement-breakpoint
ALTER TABLE story_item_progress ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY story_item_progress_school ON story_item_progress USING (publisher_id = app_publisher() AND (app_is_staff() OR school_id = app_school()))
  WITH CHECK (publisher_id = app_publisher() AND school_id = app_school());--> statement-breakpoint
CREATE POLICY story_item_progress_own ON story_item_progress AS RESTRICTIVE
  USING (user_id = app_user() OR NOT EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = app_user() AND r.role = 'STUDENT'));
