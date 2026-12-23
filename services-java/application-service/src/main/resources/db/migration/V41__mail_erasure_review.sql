-- IATS-273: mail on another person's thread that named an erased person is redacted and flagged
-- for a recruiter to check, because the name could belong to someone else.
ALTER TABLE mail_messages ADD COLUMN IF NOT EXISTS erasure_review BOOLEAN NOT NULL DEFAULT false;
