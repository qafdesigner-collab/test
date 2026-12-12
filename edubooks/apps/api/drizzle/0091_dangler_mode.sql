ALTER TABLE book_components DROP CONSTRAINT IF EXISTS book_components_display_mode_ck;--> statement-breakpoint
ALTER TABLE book_components ADD CONSTRAINT book_components_display_mode_ck CHECK (display_mode IN ('PDF', 'FLIP', 'CARDS', 'DANGLER'));
