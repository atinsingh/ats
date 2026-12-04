-- Background checks ordered through a partner (IATS-230). We keep the order, its status, the
-- partner's result level and every decision a person makes. The report itself stays with the
-- partner. No SIN, date of birth, address or email is stored here: the partner's invite collects
-- those from the candidate directly, together with the candidate's consent.

CREATE TABLE IF NOT EXISTS background_check_settings (
    tenant_id                  UUID         PRIMARY KEY,
    provider                   VARCHAR(32)  NOT NULL,
    -- The firm's group (sub-account) at the partner, e.g. a Certn group id. Not a secret.
    provider_group_id          VARCHAR(128),
    -- Business days between the pre-adverse notice and the final notice (IATS-232).
    adverse_wait_business_days INTEGER      NOT NULL DEFAULT 5,
    created_at                 TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at                 TIMESTAMPTZ  NOT NULL DEFAULT now(),
    created_by_user_id         UUID,
    updated_by_user_id         UUID,
    version                    BIGINT       NOT NULL DEFAULT 0,
    CONSTRAINT chk_bgc_settings_wait CHECK (adverse_wait_business_days BETWEEN 1 AND 30)
);

CREATE TABLE IF NOT EXISTS background_check_orders (
    id                    UUID          PRIMARY KEY,
    tenant_id             UUID          NOT NULL,
    application_id        UUID          NOT NULL REFERENCES applications (id),
    job_id                UUID          NOT NULL,
    candidate_profile_id  UUID          NOT NULL,
    provider              VARCHAR(32)   NOT NULL,
    provider_case_id      VARCHAR(128),
    -- Comma-separated CheckKind names, e.g. IDENTITY,CRIMINAL_CANADA.
    check_kinds           VARCHAR(256)  NOT NULL,
    status                VARCHAR(24)   NOT NULL,
    result                VARCHAR(24),
    -- Version of the disclosure text the recruiter confirmed the candidate was given.
    disclosure_version    VARCHAR(32)   NOT NULL,
    failure_code          VARCHAR(64),
    ordered_at            TIMESTAMPTZ   NOT NULL DEFAULT now(),
    result_received_at    TIMESTAMPTZ,
    closed_at             TIMESTAMPTZ,
    last_synced_at        TIMESTAMPTZ,
    created_at            TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ   NOT NULL DEFAULT now(),
    created_by_user_id    UUID,
    updated_by_user_id    UUID,
    version               BIGINT        NOT NULL DEFAULT 0,
    CONSTRAINT chk_bgc_status CHECK (status IN
        ('ORDERING','ORDER_FAILED','INVITED','IN_PROGRESS','ACTION_REQUIRED','COMPLETE','CANCELLED','EXPIRED')),
    CONSTRAINT chk_bgc_result CHECK (result IS NULL OR result IN
        ('CLEAR','REVIEW','CRITERIA_NOT_MET','RESTRICTED','NOT_APPLICABLE')),
    CONSTRAINT chk_bgc_kinds CHECK (length(check_kinds) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_bgc_provider_case
    ON background_check_orders (provider, provider_case_id) WHERE provider_case_id IS NOT NULL;
-- At most one open order per application.
CREATE UNIQUE INDEX IF NOT EXISTS ux_bgc_open_per_application
    ON background_check_orders (tenant_id, application_id)
    WHERE status IN ('ORDERING','INVITED','IN_PROGRESS','ACTION_REQUIRED');
CREATE INDEX IF NOT EXISTS idx_bgc_tenant_ordered ON background_check_orders (tenant_id, ordered_at DESC);
CREATE INDEX IF NOT EXISTS idx_bgc_tenant_application ON background_check_orders (tenant_id, application_id);

-- The order's own timeline, shown on screen. The firm-wide audit log gets the same facts as
-- audit events through the outbox.
CREATE TABLE IF NOT EXISTS background_check_events (
    id              UUID          PRIMARY KEY,
    tenant_id       UUID          NOT NULL,
    order_id        UUID          NOT NULL REFERENCES background_check_orders (id) ON DELETE CASCADE,
    kind            VARCHAR(48)   NOT NULL,
    from_status     VARCHAR(24),
    to_status       VARCHAR(24),
    actor_user_id   UUID,
    occurred_at     TIMESTAMPTZ   NOT NULL DEFAULT now(),
    detail          JSONB         NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_bgc_events_order ON background_check_events (tenant_id, order_id, occurred_at);
