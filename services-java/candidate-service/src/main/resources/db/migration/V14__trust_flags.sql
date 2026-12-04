-- IATS-227: Trust is worked out when a resume is read, not only when someone opens it, and the
-- people worth a closer look wait in a review list. Advice only: nothing is rejected or hidden.
CREATE TABLE candidate_trust_flags (
    candidate_profile_id UUID        PRIMARY KEY REFERENCES candidate_profiles (id) ON DELETE CASCADE,
    tenant_id            UUID        NOT NULL,
    level                VARCHAR(16) NOT NULL,
    signal_codes         TEXT[]      NOT NULL DEFAULT '{}',
    computed_at          TIMESTAMPTZ NOT NULL,
    reviewed_at          TIMESTAMPTZ,
    reviewed_by          UUID
);

CREATE INDEX idx_candidate_trust_flags_open ON candidate_trust_flags (tenant_id, computed_at DESC)
    WHERE level IN ('HIGH', 'MEDIUM');
