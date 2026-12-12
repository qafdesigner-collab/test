-- flipbooks can turn upwards like a calendar; page elements can open another page ("go to page")
ALTER TABLE book_components DROP CONSTRAINT IF EXISTS book_components_reading_direction_ck;--> statement-breakpoint
ALTER TABLE book_components ADD CONSTRAINT book_components_reading_direction_ck CHECK (reading_direction IN ('AUTO', 'LTR', 'RTL', 'TOP'));--> statement-breakpoint
ALTER TABLE page_hotspots DROP CONSTRAINT IF EXISTS page_hotspots_kind_check;--> statement-breakpoint
ALTER TABLE page_hotspots ADD CONSTRAINT page_hotspots_kind_check CHECK (kind IN ('NOTE','AUDIO','VIDEO','LINK','GAME','IMAGE','TRACE','DRAW','READ','GOTO'));
