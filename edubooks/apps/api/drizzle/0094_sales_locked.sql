-- an approved demo (now a customer) is closed to the sales team until the super admin lets them open it
ALTER TABLE schools ADD COLUMN IF NOT EXISTS sales_locked boolean NOT NULL DEFAULT false;
