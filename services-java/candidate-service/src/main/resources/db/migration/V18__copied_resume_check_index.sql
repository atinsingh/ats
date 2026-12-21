-- The copied-resume check looks up one person's fingerprints first. Without this it read every
-- fingerprint in the firm for every resume: 64 million rows for a million people.
CREATE INDEX idx_resume_text_sketches_tenant_person ON resume_text_sketches (tenant_id, candidate_profile_id);
