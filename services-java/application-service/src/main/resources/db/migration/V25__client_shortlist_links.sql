-- IATS-239: a client reviews the people submitted for one order through a private link, with no
-- Insyght account, and answers Interview or Pass. Only a SHA-256 hash of the link token is
-- stored. The names shown are the ones the recruiter chose to share when the link was made.
CREATE TABLE IF NOT EXISTS client_shortlist_links (
    id                  UUID          PRIMARY KEY,
    tenant_id           UUID          NOT NULL,
    job_id              UUID          NOT NULL,
    client_id           UUID          NOT NULL,
    contact_name        VARCHAR(120)  NOT NULL,
    token_hash          VARCHAR(64)   NOT NULL,
    expires_at          TIMESTAMPTZ   NOT NULL,
    revoked_at          TIMESTAMPTZ,
    first_viewed_at     TIMESTAMPTZ,
    last_viewed_at      TIMESTAMPTZ,
    last_response_at    TIMESTAMPTZ,
    created_at          TIMESTAMPTZ   NOT NULL DEFAULT now(),
    created_by_user_id  UUID,
    CONSTRAINT uq_client_shortlist_token UNIQUE (token_hash)
);
CREATE INDEX IF NOT EXISTS idx_client_shortlist_job ON client_shortlist_links (tenant_id, job_id, created_at DESC);

CREATE TABLE IF NOT EXISTS client_shortlist_items (
    link_id        UUID          NOT NULL REFERENCES client_shortlist_links (id) ON DELETE CASCADE,
    -- Erasing a person deletes their submittals; their name on any shared link goes with them.
    submittal_id   UUID          NOT NULL REFERENCES submittals (id) ON DELETE CASCADE,
    tenant_id      UUID          NOT NULL,
    position       INT           NOT NULL,
    display_name   VARCHAR(160)  NOT NULL,
    summary        VARCHAR(500),
    PRIMARY KEY (link_id, submittal_id)
);
