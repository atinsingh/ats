-- IATS-273 review: an offer is a client decision too, and each reply a decision closed remembers which.
ALTER TABLE submittal_decisions DROP CONSTRAINT chk_submittal_decision;
ALTER TABLE submittal_decisions ADD CONSTRAINT chk_submittal_decision
    CHECK (decision IN ('INTERVIEW', 'PASS', 'QUESTION', 'OFFER'));
ALTER TABLE mail_messages ADD COLUMN IF NOT EXISTS resolved_by_decision_id UUID;
