-- the sales team or the demo school's admin asks the super admin to make a demo school a customer
ALTER TABLE schools ADD COLUMN IF NOT EXISTS convert_requested_at timestamptz;--> statement-breakpoint
ALTER TABLE schools ADD COLUMN IF NOT EXISTS convert_requested_by text;--> statement-breakpoint
ALTER TABLE schools ADD COLUMN IF NOT EXISTS convert_note text;--> statement-breakpoint
CREATE OR REPLACE FUNCTION request_demo_conversion(sid uuid, p_note text) RETURNS TABLE(admin_id uuid, school_name text, who text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE w text; nm text;
BEGIN
  IF NOT (app_is_staff() OR (sid = app_school() AND EXISTS (SELECT 1 FROM user_roles WHERE user_id = app_user() AND school_id = sid AND role = 'SCHOOL_ADMIN'))) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  SELECT display_name || CASE WHEN app_is_staff() THEN ' (sales team)' ELSE ' (school admin)' END INTO w FROM users WHERE id = app_user();
  UPDATE schools SET convert_requested_at = now(), convert_requested_by = w, convert_note = nullif(left(trim(coalesce(p_note, '')), 1000), '')
   WHERE id = sid AND is_demo AND publisher_id = app_publisher() RETURNING name INTO nm;
  IF nm IS NULL THEN RAISE EXCEPTION 'Only a demo school can ask to become a customer.'; END IF;
  RETURN QUERY SELECT u.id, nm, w FROM users u JOIN user_roles r ON r.user_id = u.id AND r.role = 'PUBLISHER_ADMIN'
   WHERE u.publisher_id = app_publisher() AND u.school_id IS NULL AND u.status = 'ACTIVE';
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION request_demo_conversion(uuid, text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION request_demo_conversion(uuid, text) TO edubooks_app;
