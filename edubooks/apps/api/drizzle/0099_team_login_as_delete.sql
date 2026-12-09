-- "Log in as": the super admin may also open a sales person's or an editor's account (never another super admin's).
-- A sales person still only opens accounts in demo schools they made.
CREATE OR REPLACE FUNCTION start_impersonation(p_target uuid, p_token_hash bytea, p_expires timestamptz, p_ip text, p_ua text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE me uuid := app_user(); t users%ROWTYPE; nm text; sid uuid; admin boolean; sales boolean;
BEGIN
  admin := me IS NOT NULL AND EXISTS (SELECT 1 FROM user_roles WHERE user_id = me AND role = 'PUBLISHER_ADMIN' AND publisher_id = app_publisher());
  sales := me IS NOT NULL AND EXISTS (SELECT 1 FROM user_roles WHERE user_id = me AND role = 'PUBLISHER_SALES' AND publisher_id = app_publisher());
  IF NOT admin AND NOT sales THEN RAISE EXCEPTION 'Only the super admin can sign in as another user' USING ERRCODE = '42501'; END IF;
  SELECT * INTO t FROM users WHERE id = p_target;
  IF NOT FOUND OR t.publisher_id <> app_publisher() OR t.id = me THEN RAISE EXCEPTION 'Account not found' USING ERRCODE = '42501'; END IF;
  IF t.school_id IS NULL THEN
    -- a team member
    IF NOT admin THEN RAISE EXCEPTION 'You can only open accounts in your own demo schools' USING ERRCODE = '42501'; END IF;
    IF EXISTS (SELECT 1 FROM user_roles WHERE user_id = t.id AND role = 'PUBLISHER_ADMIN') THEN
      RAISE EXCEPTION 'Only sales and editor accounts can be opened, not another super admin' USING ERRCODE = '42501';
    END IF;
  ELSIF NOT admin AND NOT EXISTS (SELECT 1 FROM schools s WHERE s.id = t.school_id AND s.is_demo AND (s.demo_owner_id = me OR s.created_by = me)) THEN
    RAISE EXCEPTION 'You can only open accounts in your own demo schools' USING ERRCODE = '42501';
  END IF;
  SELECT display_name INTO nm FROM users WHERE id = me;
  INSERT INTO sessions (user_id, token_hash, expires_at, ip, user_agent, impersonator_id, impersonator_name)
    VALUES (p_target, p_token_hash, p_expires, p_ip, left(p_ua, 300), me, nm) RETURNING id INTO sid;
  RETURN sid;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION start_impersonation(uuid, bytea, timestamptz, text, text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION start_impersonation(uuid, bytea, timestamptz, text, text) TO edubooks_app;--> statement-breakpoint

-- Super admin → Team → Delete. Their schools, orders and books stay (only "made by" is cleared);
-- their own demo school is suspended, not erased. Never yourself, never the last super admin.
CREATE OR REPLACE FUNCTION kg_delete_team_member(p_user uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE me uuid := app_user(); t users%ROWTYPE;
BEGIN
  IF NOT (app_is_staff() AND EXISTS (SELECT 1 FROM user_roles WHERE user_id = me AND role = 'PUBLISHER_ADMIN' AND publisher_id = app_publisher())) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO t FROM users WHERE id = p_user AND school_id IS NULL AND publisher_id = app_publisher();
  IF NOT FOUND THEN RAISE EXCEPTION 'Team member not found' USING ERRCODE = 'P0002'; END IF;
  IF t.id = me THEN RAISE EXCEPTION 'You cannot delete your own account.' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM user_roles WHERE user_id = t.id AND role = 'PUBLISHER_ADMIN') AND NOT EXISTS (
       SELECT 1 FROM users u JOIN user_roles r ON r.user_id = u.id
        WHERE u.publisher_id = app_publisher() AND u.school_id IS NULL AND u.status = 'ACTIVE' AND r.role = 'PUBLISHER_ADMIN' AND u.id <> t.id) THEN
    RAISE EXCEPTION 'There must always be at least one super admin.' USING ERRCODE = '22023';
  END IF;
  UPDATE schools SET status = 'SUSPENDED' WHERE demo_owner_id = t.id AND is_demo;
  DELETE FROM users WHERE id = t.id;
  RETURN t.display_name;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION kg_delete_team_member(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION kg_delete_team_member(uuid) TO edubooks_app;
