-- The shortlist link behind the submittal's latest change. Any other change clears it, so a client can
-- only correct an answer that is still their own.
ALTER TABLE submittals ADD COLUMN IF NOT EXISTS answered_by_link_id UUID;
