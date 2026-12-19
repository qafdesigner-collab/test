-- The school service agreement (UAE): the publisher's settings, and each school's signed acceptance (kept as evidence, never changed).
CREATE TABLE IF NOT EXISTS agreement_settings (
  publisher_id uuid PRIMARY KEY REFERENCES publishers(id) ON DELETE CASCADE,
  required boolean NOT NULL DEFAULT true,
  emirate text NOT NULL DEFAULT 'Dubai',
  courts text NOT NULL DEFAULT 'ONSHORE' CHECK (courts IN ('ONSHORE', 'DIFC', 'ADGM')),
  extra text NOT NULL DEFAULT '' CHECK (length(extra) <= 20000),
  revision integer NOT NULL DEFAULT 1,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS school_agreements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  publisher_id uuid NOT NULL REFERENCES publishers(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  version text NOT NULL,
  text_hash text NOT NULL,
  body text NOT NULL,
  signer_id uuid NOT NULL,
  signer_name text NOT NULL CHECK (length(signer_name) BETWEEN 3 AND 120),
  signer_title text NOT NULL CHECK (length(signer_title) BETWEEN 2 AND 120),
  signer_email text,
  confirmations jsonb NOT NULL DEFAULT '[]',
  ip text,
  user_agent text,
  accepted_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS school_agreements_school_idx ON school_agreements (school_id, accepted_at DESC);--> statement-breakpoint
ALTER TABLE agreement_settings ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE school_agreements ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS agreement_settings_tenant ON agreement_settings;--> statement-breakpoint
CREATE POLICY agreement_settings_tenant ON agreement_settings USING (publisher_id = app_publisher())
  WITH CHECK (publisher_id = app_publisher() AND app_is_staff());--> statement-breakpoint
DROP POLICY IF EXISTS school_agreements_school ON school_agreements;--> statement-breakpoint
CREATE POLICY school_agreements_school ON school_agreements USING (publisher_id = app_publisher() AND (app_is_staff() OR school_id = app_school()))
  WITH CHECK (publisher_id = app_publisher() AND school_id = app_school());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON agreement_settings TO edubooks_app;--> statement-breakpoint
-- signed agreements are evidence: they can be added and read, never edited or removed by the app
GRANT SELECT, INSERT ON school_agreements TO edubooks_app;--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON school_agreements FROM edubooks_app;
