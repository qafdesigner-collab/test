-- Book-page games a teacher or the publisher adds on a page: a picture puzzle, a matching question and a memory game.
-- What a child sends from them is a result (pieces, right answers, moves, time), not a picture or a recording.
ALTER TABLE page_hotspots DROP CONSTRAINT IF EXISTS page_hotspots_kind_check;--> statement-breakpoint
ALTER TABLE page_hotspots ADD CONSTRAINT page_hotspots_kind_check CHECK (kind IN ('NOTE','AUDIO','VIDEO','LINK','GAME','IMAGE','TRACE','DRAW','READ','GOTO','PUZZLE','MATCH','MEMORY'));--> statement-breakpoint
ALTER TABLE page_work ADD COLUMN IF NOT EXISTS result jsonb;--> statement-breakpoint
ALTER TABLE page_work DROP CONSTRAINT IF EXISTS page_work_kind_check;--> statement-breakpoint
ALTER TABLE page_work ADD CONSTRAINT page_work_kind_check CHECK (kind IN ('TRACE','DRAW','READ','PUZZLE','MATCH','MEMORY'));--> statement-breakpoint
ALTER TABLE page_work DROP CONSTRAINT IF EXISTS page_work_content_check;--> statement-breakpoint
ALTER TABLE page_work ADD CONSTRAINT page_work_content_check CHECK (image IS NOT NULL OR audio_id IS NOT NULL OR kind = 'READ' OR result IS NOT NULL);
