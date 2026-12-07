-- Super admin → Updates → Optimise: which files were already made smaller, and a safe database tidy-up
ALTER TABLE digital_assets ADD COLUMN IF NOT EXISTS optimized_at timestamptz;--> statement-breakpoint
CREATE OR REPLACE FUNCTION kg_tidy_database() RETURNS TABLE(sessions_removed int, notifications_removed int, messages_removed int)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s int; n int; m int;
BEGIN
  IF NOT (app_is_staff() AND EXISTS (SELECT 1 FROM user_roles WHERE user_id = app_user() AND role = 'PUBLISHER_ADMIN' AND publisher_id = app_publisher())) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  -- sign-ins that ended a while ago
  DELETE FROM sessions WHERE (expires_at < now() - interval '1 day' OR revoked_at < now() - interval '7 days')
    AND user_id IN (SELECT id FROM users WHERE publisher_id = app_publisher());
  GET DIAGNOSTICS s = ROW_COUNT;
  -- notifications people read more than 90 days ago
  DELETE FROM notifications WHERE publisher_id = app_publisher() AND read_at < now() - interval '90 days';
  GET DIAGNOSTICS n = ROW_COUNT;
  -- emails / messages already sent more than 30 days ago
  DELETE FROM message_outbox WHERE publisher_id = app_publisher() AND status = 'SENT' AND sent_at < now() - interval '30 days';
  GET DIAGNOSTICS m = ROW_COUNT;
  -- fresh statistics, so PostgreSQL picks fast ways to answer
  ANALYZE;
  RETURN QUERY SELECT s, n, m;
END $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION kg_tidy_database() TO edubooks_app;
