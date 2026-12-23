-- IATS-271: when the firm asked the client to answer by, in which time zone it was set, and when the
-- client first decided (Interview or Pass; a question does not count). Links made before this were
-- chased after three days, so they get created_at + 3 days and keep behaving as they did. Their first
-- decision is not known; the latest answer is the closest there is. The default keeps pods still on
-- the old code able to make links during a rolling deploy.
ALTER TABLE client_shortlist_links ADD COLUMN IF NOT EXISTS reply_by TIMESTAMPTZ;
UPDATE client_shortlist_links SET reply_by = created_at + interval '3 days' WHERE reply_by IS NULL;
ALTER TABLE client_shortlist_links ALTER COLUMN reply_by SET DEFAULT now() + interval '3 days';
ALTER TABLE client_shortlist_links ALTER COLUMN reply_by SET NOT NULL;
ALTER TABLE client_shortlist_links ADD COLUMN IF NOT EXISTS reply_by_zone VARCHAR(64);
ALTER TABLE client_shortlist_links ADD COLUMN IF NOT EXISTS first_response_at TIMESTAMPTZ;
UPDATE client_shortlist_links SET first_response_at = last_response_at WHERE first_response_at IS NULL;
