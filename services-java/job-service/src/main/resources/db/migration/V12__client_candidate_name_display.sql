-- IATS-271: some clients want to see the people a firm puts forward by initials only until they
-- choose to interview. Shortlist links copy this when they are made, so a later change does not
-- alter a pack already sent.
ALTER TABLE clients
    ADD COLUMN IF NOT EXISTS candidate_name_display VARCHAR(16) NOT NULL DEFAULT 'FULL';
ALTER TABLE clients DROP CONSTRAINT IF EXISTS chk_client_candidate_name_display;
ALTER TABLE clients
    ADD CONSTRAINT chk_client_candidate_name_display CHECK (candidate_name_display IN ('FULL', 'INITIALS'));
