-- IATS-271: when a recruiter last opened a reminder email to the client. The server sends nothing.
ALTER TABLE client_shortlist_links ADD COLUMN IF NOT EXISTS last_reminded_at TIMESTAMPTZ;
