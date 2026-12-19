-- Story shop and payments: story licences (grants) for children, requests through the school, and payments
-- (bank transfer with a proof, a payment link, or a card gateway) that the publisher turns on one by one.
ALTER TABLE stories ADD COLUMN IF NOT EXISTS in_shop boolean NOT NULL DEFAULT false;--> statement-breakpoint
ALTER TABLE stories ADD COLUMN IF NOT EXISTS price_cents integer CHECK (price_cents IS NULL OR price_cents BETWEEN 0 AND 100000000);--> statement-breakpoint
-- the publisher's payment settings (secrets are stored sealed and never sent to the browser)
CREATE TABLE IF NOT EXISTS payment_settings (
  publisher_id uuid PRIMARY KEY REFERENCES publishers(id),
  enabled boolean NOT NULL DEFAULT false,
  currency text NOT NULL DEFAULT 'AED' CHECK (currency ~ '^[A-Z]{3}$'),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 1000),
  bank_on boolean NOT NULL DEFAULT false,
  bank jsonb NOT NULL DEFAULT '{}',
  link_on boolean NOT NULL DEFAULT false,
  link jsonb NOT NULL DEFAULT '{}',
  card_on boolean NOT NULL DEFAULT false,
  card_provider text CHECK (card_provider IS NULL OR card_provider IN ('NGENIUS', 'TELR', 'STRIPE')),
  card_config jsonb NOT NULL DEFAULT '{}',
  card_secret text NOT NULL DEFAULT '',
  school_on boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
-- a child asks for a story through the school (the school admin says yes or no)
CREATE TABLE IF NOT EXISTS story_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  publisher_id uuid NOT NULL REFERENCES publishers(id),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  story_id uuid NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'DECLINED')),
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  reply text NOT NULL DEFAULT '' CHECK (char_length(reply) <= 500),
  created_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS story_requests_open_uq ON story_requests (student_id, story_id) WHERE status = 'PENDING';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS story_requests_school_idx ON story_requests (school_id, status);--> statement-breakpoint
-- a payment for a story for a child
CREATE TABLE IF NOT EXISTS story_purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  publisher_id uuid NOT NULL REFERENCES publishers(id),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  payer_id uuid REFERENCES users(id) ON DELETE SET NULL,
  student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  story_id uuid REFERENCES stories(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(title) <= 200),
  amount_cents integer NOT NULL CHECK (amount_cents >= 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  method text NOT NULL CHECK (method IN ('BANK', 'LINK', 'CARD', 'SCHOOL')),
  provider text,
  reference text NOT NULL UNIQUE CHECK (char_length(reference) <= 20),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PROOF_SENT', 'PAID', 'REJECTED', 'CANCELLED', 'FAILED', 'BILL_SCHOOL')),
  payer_note text NOT NULL DEFAULT '' CHECK (char_length(payer_note) <= 500),
  provider_ref text,
  checkout_url text,
  request_id uuid REFERENCES story_requests(id) ON DELETE SET NULL,
  paid_at timestamptz,
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_note text NOT NULL DEFAULT '' CHECK (char_length(review_note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS story_purchases_status_idx ON story_purchases (publisher_id, status, created_at DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS story_purchases_payer_idx ON story_purchases (payer_id, created_at DESC);--> statement-breakpoint
-- the proof of a bank transfer (a photo or a PDF of the receipt)
CREATE TABLE IF NOT EXISTS payment_proofs (
  purchase_id uuid PRIMARY KEY REFERENCES story_purchases(id) ON DELETE CASCADE,
  publisher_id uuid NOT NULL REFERENCES publishers(id),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (char_length(name) <= 200),
  mime text NOT NULL,
  size integer NOT NULL,
  data bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
-- a story licence for one child (bought, or given by the school)
CREATE TABLE IF NOT EXISTS story_grants (
  publisher_id uuid NOT NULL REFERENCES publishers(id),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  story_id uuid NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('PURCHASE', 'SCHOOL')),
  purchase_id uuid REFERENCES story_purchases(id) ON DELETE SET NULL,
  request_id uuid REFERENCES story_requests(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (student_id, story_id)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS story_grants_story_idx ON story_grants (story_id);--> statement-breakpoint
-- who may be told about a new payment: the publisher's staff (school users can't see staff accounts)
CREATE OR REPLACE FUNCTION app_staff_user_ids() RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT DISTINCT u.id FROM users u JOIN user_roles r ON r.user_id = u.id
  WHERE u.publisher_id = app_publisher() AND u.school_id IS NULL AND r.role::text IN ('PUBLISHER_ADMIN', 'PUBLISHER_EDITOR')
$$;--> statement-breakpoint
ALTER TABLE payment_settings ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY payment_settings_read ON payment_settings FOR SELECT USING (publisher_id = app_publisher());--> statement-breakpoint
CREATE POLICY payment_settings_write ON payment_settings FOR ALL USING (publisher_id = app_publisher() AND app_is_staff()) WITH CHECK (publisher_id = app_publisher() AND app_is_staff());--> statement-breakpoint
ALTER TABLE story_requests ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY story_requests_school ON story_requests USING (publisher_id = app_publisher() AND (app_is_staff() OR school_id = app_school()))
  WITH CHECK (publisher_id = app_publisher() AND (app_is_staff() OR school_id = app_school()));--> statement-breakpoint
ALTER TABLE story_purchases ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY story_purchases_school ON story_purchases USING (publisher_id = app_publisher() AND (app_is_staff() OR school_id = app_school()))
  WITH CHECK (publisher_id = app_publisher() AND (app_is_staff() OR school_id = app_school()));--> statement-breakpoint
ALTER TABLE payment_proofs ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY payment_proofs_school ON payment_proofs USING (publisher_id = app_publisher() AND (app_is_staff() OR school_id = app_school()))
  WITH CHECK (publisher_id = app_publisher() AND (app_is_staff() OR school_id = app_school()));--> statement-breakpoint
ALTER TABLE story_grants ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY story_grants_school ON story_grants USING (publisher_id = app_publisher() AND (app_is_staff() OR school_id = app_school()))
  WITH CHECK (publisher_id = app_publisher() AND (app_is_staff() OR school_id = app_school()));--> statement-breakpoint
-- parents and students only see their own rows (a parent: the rows they paid, or of their own children)
CREATE POLICY story_purchases_own ON story_purchases AS RESTRICTIVE
  USING (payer_id = app_user() OR student_id = app_user()
    OR EXISTS (SELECT 1 FROM parent_students ps WHERE ps.parent_id = app_user() AND ps.student_id = story_purchases.student_id)
    OR NOT EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = app_user() AND r.role::text IN ('STUDENT', 'PARENT')));--> statement-breakpoint
CREATE POLICY payment_proofs_own ON payment_proofs AS RESTRICTIVE
  USING (uploaded_by = app_user() OR NOT EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = app_user() AND r.role::text IN ('STUDENT', 'PARENT')));--> statement-breakpoint
CREATE POLICY story_requests_own ON story_requests AS RESTRICTIVE
  USING (student_id = app_user() OR requested_by = app_user()
    OR EXISTS (SELECT 1 FROM parent_students ps WHERE ps.parent_id = app_user() AND ps.student_id = story_requests.student_id)
    OR NOT EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = app_user() AND r.role::text IN ('STUDENT', 'PARENT')));--> statement-breakpoint
CREATE POLICY story_grants_own ON story_grants AS RESTRICTIVE
  USING (student_id = app_user()
    OR EXISTS (SELECT 1 FROM parent_students ps WHERE ps.parent_id = app_user() AND ps.student_id = story_grants.student_id)
    OR NOT EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = app_user() AND r.role::text IN ('STUDENT', 'PARENT')));
