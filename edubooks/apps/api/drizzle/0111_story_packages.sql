-- A story can be a whole app or CD package (an Adobe AIR app, a Flash CD): its files are kept together like a book's
-- CD package and played with Ruffle, page by page. The package belongs to the story instead of a book part.
ALTER TABLE flipbooks ALTER COLUMN component_id DROP NOT NULL;--> statement-breakpoint
ALTER TABLE flipbooks ADD COLUMN IF NOT EXISTS story_id uuid REFERENCES stories(id) ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE flipbooks DROP CONSTRAINT IF EXISTS flipbooks_owner_check;--> statement-breakpoint
ALTER TABLE flipbooks ADD CONSTRAINT flipbooks_owner_check CHECK ((component_id IS NULL) <> (story_id IS NULL));--> statement-breakpoint
CREATE INDEX IF NOT EXISTS flipbooks_story_idx ON flipbooks (story_id);--> statement-breakpoint
ALTER TABLE story_resources ADD COLUMN IF NOT EXISTS package_id uuid REFERENCES flipbooks(id) ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE story_resources DROP CONSTRAINT IF EXISTS story_resources_check;--> statement-breakpoint
ALTER TABLE story_resources DROP CONSTRAINT IF EXISTS story_resources_one_check;--> statement-breakpoint
ALTER TABLE story_resources ADD CONSTRAINT story_resources_one_check CHECK (num_nonnulls(asset_id, game_id, package_id) = 1);
