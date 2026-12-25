-- for the login message of a demo school whose days are over: is it over, and where can they write to the sales team
CREATE OR REPLACE FUNCTION demo_school_expired(sid uuid) RETURNS TABLE(expired boolean, email text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.is_demo AND s.demo_expires_at < now(), nullif(trim(coalesce(p.settings -> 'company' ->> 'email', '')), '')
  FROM schools s JOIN publishers p ON p.id = s.publisher_id WHERE s.id = sid $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION demo_school_expired(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION demo_school_expired(uuid) TO edubooks_app;
