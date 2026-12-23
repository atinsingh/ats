-- IATS-273: why erasure put a message in the review queue, for the admin who decides.
ALTER TABLE mail_messages ADD COLUMN IF NOT EXISTS erasure_review_reason VARCHAR(24);
ALTER TABLE mail_messages DROP CONSTRAINT IF EXISTS chk_mail_message_erasure_reason;
ALTER TABLE mail_messages ADD CONSTRAINT chk_mail_message_erasure_reason CHECK (
    erasure_review_reason IS NULL
    OR erasure_review_reason IN ('name_only', 'weak_name', 'excluded_address', 'bulk_delete'));
CREATE INDEX IF NOT EXISTS idx_mail_messages_erasure_review ON mail_messages (tenant_id, at DESC) WHERE erasure_review;
