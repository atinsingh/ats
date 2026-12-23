-- IATS-271: a client-ready pack. The link keeps the firm's name and how the client sees people's
-- names as they were when it was made, so a later change to the client does not alter a sent pack.
ALTER TABLE client_shortlist_links ADD COLUMN IF NOT EXISTS firm_name VARCHAR(120);
ALTER TABLE client_shortlist_links
    ADD COLUMN IF NOT EXISTS name_display VARCHAR(16) NOT NULL DEFAULT 'FULL';
ALTER TABLE client_shortlist_links DROP CONSTRAINT IF EXISTS chk_client_shortlist_name_display;
ALTER TABLE client_shortlist_links
    ADD CONSTRAINT chk_client_shortlist_name_display CHECK (name_display IN ('FULL', 'INITIALS'));
CREATE INDEX IF NOT EXISTS idx_client_shortlist_client ON client_shortlist_links (tenant_id, client_id, created_at DESC);
