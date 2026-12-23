-- IATS-271: the times a client offers when they ask to interview through a shortlist link, and the
-- "Book the interview" step that answer makes. source_key stops one answer making two steps.
ALTER TABLE submittals ADD COLUMN IF NOT EXISTS client_availability VARCHAR(280);
ALTER TABLE next_steps ADD COLUMN IF NOT EXISTS source_key VARCHAR(80);
CREATE UNIQUE INDEX IF NOT EXISTS ux_next_steps_source ON next_steps (tenant_id, source_key) WHERE source_key IS NOT NULL;
