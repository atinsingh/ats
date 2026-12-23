-- IATS-273: when a domain last passed a full DNS check. A domain with none for 7 days is demoted even
-- when every check since was inconclusive (lookups failing).
ALTER TABLE agency_mail_domains ADD COLUMN IF NOT EXISTS last_verified_ok_at TIMESTAMPTZ;
UPDATE agency_mail_domains SET last_verified_ok_at = verified_at WHERE status = 'VERIFIED' AND last_verified_ok_at IS NULL;
