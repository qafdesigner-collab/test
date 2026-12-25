-- Teacher Academy is now part of Teacher Training: new default names (settings a publisher changed stay as they are)
ALTER TABLE academy_settings ALTER COLUMN academy_name SET DEFAULT 'Teacher Training';--> statement-breakpoint
ALTER TABLE academy_settings ALTER COLUMN signer1_title SET DEFAULT 'Training Director';--> statement-breakpoint
UPDATE academy_settings SET academy_name = 'Teacher Training' WHERE academy_name = 'Teacher Professional Development Academy';--> statement-breakpoint
UPDATE academy_settings SET signer1_title = 'Training Director' WHERE signer1_title = 'Academy Director';--> statement-breakpoint
CREATE OR REPLACE FUNCTION academy_verify(num text) RETURNS TABLE (number text, teacher_name text, course_title text, course_code text, hours numeric, school_name text, issued_at timestamptz, revoked boolean, academy text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.number, c.teacher_name, c.course_title, c.course_code, c.hours, c.school_name, c.issued_at, c.revoked_at IS NOT NULL,
    coalesce((SELECT s.academy_name FROM academy_settings s WHERE s.publisher_id = c.publisher_id), 'Teacher Training')
  FROM academy_certificates c WHERE upper(c.number) = upper(trim(num)) LIMIT 1
$$;
