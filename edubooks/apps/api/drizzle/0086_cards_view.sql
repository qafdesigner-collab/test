-- Cards view: flashcards, danglers and posters shown as cards (stack, slideshow, collage, carousel…) instead of a flipbook.
ALTER TABLE book_components DROP CONSTRAINT IF EXISTS book_components_display_mode_ck;--> statement-breakpoint
ALTER TABLE book_components ADD CONSTRAINT book_components_display_mode_ck CHECK (display_mode IN ('PDF', 'FLIP', 'CARDS'));
