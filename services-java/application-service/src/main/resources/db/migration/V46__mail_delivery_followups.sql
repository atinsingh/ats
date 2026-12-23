-- IATS-273 review: only the client's message drives its delivery state, not the recruiter's copy.
ALTER TABLE mail_outbox ADD COLUMN IF NOT EXISTS is_copy BOOLEAN NOT NULL DEFAULT false;
-- A delivery report matched to the message it is about.
CREATE INDEX IF NOT EXISTS idx_mail_messages_outbound_id ON mail_messages (tenant_id, message_id) WHERE direction = 'OUTBOUND';
