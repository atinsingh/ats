-- IATS-273 review follow-ups.
-- A wrong-match correction restores only when nothing changed the submittal since the decision.
ALTER TABLE submittal_decisions ADD COLUMN IF NOT EXISTS resulting_version BIGINT;
-- Nightly DNS checks demote a domain only after three definitive failures a day apart; a demoted
-- domain still receives replies on its existing threads but cannot send.
ALTER TABLE agency_mail_domains ADD COLUMN IF NOT EXISTS check_failures INT NOT NULL DEFAULT 0;
ALTER TABLE agency_mail_domains ADD COLUMN IF NOT EXISTS last_failure_at TIMESTAMPTZ;
ALTER TABLE agency_mail_domains ADD COLUMN IF NOT EXISTS demoted_at TIMESTAMPTZ;
