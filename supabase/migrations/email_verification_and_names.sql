-- Email verification + First/Last name for customer accounts.
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.

ALTER TABLE customers ADD COLUMN IF NOT EXISTS first_name TEXT;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS last_name TEXT;

-- Existing customers start as unverified, so each is asked for an emailed code once at their next login.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS email_verified BOOLEAN DEFAULT false;

-- Fill first/last name for existing accounts from the old full "name" (last word = last name).
UPDATE customers
SET first_name = CASE WHEN position(' ' IN trim(name)) > 0
                      THEN regexp_replace(trim(name), '\s+\S+$', '')
                      ELSE trim(name) END,
    last_name  = CASE WHEN position(' ' IN trim(name)) > 0
                      THEN regexp_replace(trim(name), '^.*\s', '')
                      ELSE '' END
WHERE first_name IS NULL AND name IS NOT NULL;
