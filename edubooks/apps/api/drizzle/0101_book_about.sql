-- "About this book": author, introduction, what children learn, standards, skills — shown on the book's start screen
ALTER TABLE book_packages ADD COLUMN IF NOT EXISTS about jsonb;
