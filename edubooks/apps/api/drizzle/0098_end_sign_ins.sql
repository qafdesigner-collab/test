-- Ends another person's sign-ins (after a new password, a suspension or a role change).
-- Sessions are private to their owner (RLS), so this runs with the owner's rights, but only for people the caller manages:
-- the publisher's team for staff, the own school's people for a school admin.
CREATE OR REPLACE FUNCTION kg_end_sign_ins(p_user uuid, p_keep_impersonated boolean DEFAULT false) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int;
BEGIN
  IF NOT (p_user = app_user() OR EXISTS (SELECT 1 FROM users u WHERE u.id = p_user AND u.publisher_id = app_publisher() AND (
       app_is_staff()
       OR (u.school_id IS NOT NULL AND u.school_id = app_school()
           AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = app_user() AND r.role = 'SCHOOL_ADMIN'))))) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  UPDATE sessions SET revoked_at = now() WHERE user_id = p_user AND revoked_at IS NULL AND (NOT p_keep_impersonated OR impersonator_id IS NULL);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION kg_end_sign_ins(uuid, boolean) TO edubooks_app;
