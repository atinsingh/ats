-- IATS-236: what the recruiter concluded after looking, so a firm can count fraud caught and false
-- alarms. A record only: a "concern" rejects, hides or contacts nobody.
ALTER TABLE candidate_trust_flags
    ADD COLUMN review_outcome VARCHAR(16),
    ADD CONSTRAINT chk_trust_review_outcome CHECK (review_outcome IN ('CONCERN', 'CLEARED'));
