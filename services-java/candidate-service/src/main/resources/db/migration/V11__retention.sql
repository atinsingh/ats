-- IATS-203: per-firm retention rule (no "keep forever"), holds, and proof of each purge.

CREATE TABLE tenant_privacy_settings (
    tenant_id            UUID         PRIMARY KEY,
    retention_months     INTEGER      NOT NULL,
    updated_at           TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_by_user_id   UUID,
    CONSTRAINT chk_retention_months CHECK (retention_months BETWEEN 6 AND 120)
);

-- A recruiter can keep a person past the rule, for example while they are in an active process.
ALTER TABLE candidate_profiles ADD COLUMN retention_hold_until TIMESTAMPTZ;

-- Each purge leaves a RETENTION request row (ids and dates only) as proof.
ALTER TABLE privacy_requests DROP CONSTRAINT chk_privacy_request_kind;
ALTER TABLE privacy_requests
    ADD CONSTRAINT chk_privacy_request_kind CHECK (kind IN ('ACCESS', 'DELETION', 'RETENTION'));

CREATE INDEX idx_resumes_tenant_candidate_received ON resumes (tenant_id, candidate_profile_id, received_at DESC);
