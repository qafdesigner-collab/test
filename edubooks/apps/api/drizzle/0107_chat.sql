-- The chat beside every page: one-to-one chats and groups inside a school, blocking, and reports to the school.
-- Who may start a chat with whom is decided by the app (principal: everyone; teachers: staff and their own
-- students and parents; students: their own teachers; parents: the school office and their children's teachers).
CREATE TABLE IF NOT EXISTS chat_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  publisher_id uuid NOT NULL REFERENCES publishers(id),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('DIRECT', 'GROUP')),
  name text NOT NULL DEFAULT '' CHECK (length(name) <= 80),
  emoji text NOT NULL DEFAULT '' CHECK (length(emoji) <= 16),
  owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
  owner_only boolean NOT NULL DEFAULT false,
  -- one direct chat per pair: the two user ids in order
  pair_key text,
  reported_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_message_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'DIRECT') = (pair_key IS NOT NULL))
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS chat_threads_pair_uq ON chat_threads (school_id, pair_key) WHERE pair_key IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS chat_threads_school_idx ON chat_threads (school_id, last_message_at DESC);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS chat_members (
  thread_id uuid NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  publisher_id uuid NOT NULL REFERENCES publishers(id),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  last_read_at timestamptz NOT NULL DEFAULT '-infinity',
  muted boolean NOT NULL DEFAULT false,
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz,
  PRIMARY KEY (thread_id, user_id)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS chat_members_user_idx ON chat_members (user_id) WHERE left_at IS NULL;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  publisher_id uuid NOT NULL REFERENCES publishers(id),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  thread_id uuid NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  sender_id uuid REFERENCES users(id) ON DELETE SET NULL,
  body text NOT NULL DEFAULT '' CHECK (length(body) <= 2000),
  audio_id uuid REFERENCES audio_clips(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS chat_messages_thread_idx ON chat_messages (thread_id, created_at);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS chat_messages_audio_idx ON chat_messages (audio_id) WHERE audio_id IS NOT NULL;--> statement-breakpoint

-- blocker no longer sees what the blocked person writes (to them or in a group); the blocked person is not told
CREATE TABLE IF NOT EXISTS chat_blocks (
  blocker_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  publisher_id uuid NOT NULL REFERENCES publishers(id),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);--> statement-breakpoint

ALTER TABLE chat_threads ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE chat_members ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE chat_blocks ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS chat_threads_school ON chat_threads;--> statement-breakpoint
CREATE POLICY chat_threads_school ON chat_threads USING (publisher_id = app_publisher() AND (app_is_staff() OR school_id = app_school()))
  WITH CHECK (publisher_id = app_publisher() AND school_id = app_school());--> statement-breakpoint
DROP POLICY IF EXISTS chat_members_school ON chat_members;--> statement-breakpoint
CREATE POLICY chat_members_school ON chat_members USING (publisher_id = app_publisher() AND (app_is_staff() OR school_id = app_school()))
  WITH CHECK (publisher_id = app_publisher() AND school_id = app_school());--> statement-breakpoint
DROP POLICY IF EXISTS chat_messages_school ON chat_messages;--> statement-breakpoint
CREATE POLICY chat_messages_school ON chat_messages USING (publisher_id = app_publisher() AND (app_is_staff() OR school_id = app_school()))
  WITH CHECK (publisher_id = app_publisher() AND school_id = app_school());--> statement-breakpoint
DROP POLICY IF EXISTS chat_blocks_school ON chat_blocks;--> statement-breakpoint
CREATE POLICY chat_blocks_school ON chat_blocks USING (publisher_id = app_publisher() AND (app_is_staff() OR school_id = app_school()))
  WITH CHECK (publisher_id = app_publisher() AND school_id = app_school());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON chat_threads, chat_members, chat_messages, chat_blocks TO edubooks_app;--> statement-breakpoint

-- when a student's data is erased, their chats go too
CREATE OR REPLACE FUNCTION chat_erase_student() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.display_name = 'Deleted student' AND OLD.display_name IS DISTINCT FROM 'Deleted student' THEN
    DELETE FROM chat_threads t WHERE t.kind = 'DIRECT' AND EXISTS (SELECT 1 FROM chat_members m WHERE m.thread_id = t.id AND m.user_id = NEW.id);
    DELETE FROM chat_messages WHERE sender_id = NEW.id;
    DELETE FROM chat_members WHERE user_id = NEW.id;
    DELETE FROM chat_blocks WHERE blocker_id = NEW.id OR blocked_id = NEW.id;
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
DROP TRIGGER IF EXISTS chat_erase_student ON users;--> statement-breakpoint
CREATE TRIGGER chat_erase_student AFTER UPDATE OF display_name ON users FOR EACH ROW EXECUTE FUNCTION chat_erase_student();
