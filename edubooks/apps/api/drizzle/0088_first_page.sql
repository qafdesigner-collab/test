-- the PDF page that is page 1 of the printed book; earlier pages (cover, title, contents…) are shown as "Intro"
ALTER TABLE book_components ADD COLUMN IF NOT EXISTS first_page integer NOT NULL DEFAULT 1;
DO $$ BEGIN
  ALTER TABLE book_components ADD CONSTRAINT book_components_first_page_chk CHECK (first_page BETWEEN 1 AND 5000);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
