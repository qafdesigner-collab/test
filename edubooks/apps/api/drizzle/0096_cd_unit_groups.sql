-- CD lessons put together in units (Unit 1 → its lessons); readers open a unit, then a lesson
ALTER TABLE flipbooks ADD COLUMN IF NOT EXISTS group_title text;
