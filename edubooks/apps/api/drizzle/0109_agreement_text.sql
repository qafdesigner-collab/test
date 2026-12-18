-- the publisher's own edited agreement text (sections); empty = the standard UAE text
ALTER TABLE agreement_settings ADD COLUMN IF NOT EXISTS custom jsonb;
