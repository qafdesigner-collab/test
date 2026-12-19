-- Face / fingerprint sign-in (passkeys, WebAuthn): one row per device a person turned it on for.
-- Only the device's public key is kept; the face or fingerprint never leaves the device.
CREATE TABLE IF NOT EXISTS user_passkeys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  publisher_id uuid NOT NULL REFERENCES publishers(id),
  school_id uuid REFERENCES schools(id) ON DELETE CASCADE,
  credential_id text NOT NULL UNIQUE CHECK (length(credential_id) BETWEEN 16 AND 1400),
  public_key text NOT NULL CHECK (length(public_key) < 4000),
  sign_count bigint NOT NULL DEFAULT 0,
  name text NOT NULL DEFAULT '' CHECK (length(name) <= 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS user_passkeys_user_idx ON user_passkeys (user_id);--> statement-breakpoint
ALTER TABLE user_passkeys ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS user_passkeys_own ON user_passkeys;--> statement-breakpoint
CREATE POLICY user_passkeys_own ON user_passkeys
  USING (publisher_id = app_publisher() AND user_id = app_user())
  WITH CHECK (publisher_id = app_publisher() AND user_id = app_user());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON user_passkeys TO edubooks_app;--> statement-breakpoint
-- Signing in with a passkey happens before anyone is signed in: look the key up (with what sign-in needs to know).
CREATE OR REPLACE FUNCTION passkey_find(p_credential text)
RETURNS TABLE (user_id uuid, publisher_id uuid, school_id uuid, public_key text, sign_count bigint, user_status account_status, school_status account_status, locked_until timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT u.id, u.publisher_id, u.school_id, k.public_key, k.sign_count, u.status,
         CASE WHEN s.is_demo AND s.demo_expires_at < now() THEN 'SUSPENDED'::account_status ELSE s.status END, u.locked_until
  FROM user_passkeys k JOIN users u ON u.id = k.user_id LEFT JOIN schools s ON s.id = u.school_id
  WHERE k.credential_id = p_credential
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION passkey_find(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION passkey_find(text) TO edubooks_app;--> statement-breakpoint
CREATE OR REPLACE FUNCTION passkey_used(p_credential text, p_count bigint)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE user_passkeys SET sign_count = greatest(sign_count, p_count), last_used_at = now() WHERE credential_id = p_credential
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION passkey_used(text, bigint) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION passkey_used(text, bigint) TO edubooks_app;
