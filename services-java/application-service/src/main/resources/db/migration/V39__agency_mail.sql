-- IATS-273: Insyght sends submittals from the agency's own reply subdomain and captures the client's
-- decision from replies, with no third-party mailbox.

-- One sending domain per firm. The DKIM private key is encrypted at rest (AES-256-GCM, key from
-- JOBOCATE_MAIL_KEY) and never leaves application-service. A domain can be VERIFIED for one firm
-- only, so one firm cannot take over another's replies.
CREATE TABLE IF NOT EXISTS agency_mail_domains (
    id                    UUID          PRIMARY KEY,
    tenant_id             UUID          NOT NULL,
    domain                VARCHAR(253)  NOT NULL,
    reply_subdomain       VARCHAR(253)  NOT NULL,
    dkim_selector         VARCHAR(63)   NOT NULL,
    dkim_private_key_enc  TEXT          NOT NULL,
    dkim_public_key       TEXT          NOT NULL,
    status                VARCHAR(16)   NOT NULL DEFAULT 'PENDING',
    mx_ok                 BOOLEAN,
    spf_ok                BOOLEAN,
    dkim_ok               BOOLEAN,
    dmarc_ok              BOOLEAN,
    verified_at           TIMESTAMPTZ,
    last_checked_at       TIMESTAMPTZ,
    created_at            TIMESTAMPTZ   NOT NULL DEFAULT now(),
    created_by_user_id    UUID,
    updated_at            TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT uq_agency_mail_domain_tenant UNIQUE (tenant_id),
    CONSTRAINT chk_agency_mail_domain_status CHECK (status IN ('PENDING', 'VERIFIED', 'FAILED'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_agency_mail_domain_verified
    ON agency_mail_domains (domain) WHERE status = 'VERIFIED';
CREATE UNIQUE INDEX IF NOT EXISTS uq_agency_mail_reply_host_verified
    ON agency_mail_domains (reply_subdomain) WHERE status = 'VERIFIED';
CREATE INDEX IF NOT EXISTS idx_agency_mail_reply_host ON agency_mail_domains (reply_subdomain);

-- Each recruiter's sending identity on the reply subdomain. The copy address must be on the
-- agency's own domain (checked in MailSenderService).
CREATE TABLE IF NOT EXISTS agency_mail_senders (
    tenant_id     UUID          NOT NULL,
    user_id       UUID          NOT NULL,
    local_part    VARCHAR(40)   NOT NULL,
    display_name  VARCHAR(120)  NOT NULL,
    copy_to       VARCHAR(254),
    time_zone     VARCHAR(64)   NOT NULL DEFAULT 'UTC',
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, user_id),
    CONSTRAINT uq_agency_mail_sender_local UNIQUE (tenant_id, local_part)
);

-- One thread per submittal email. Inbound mail is matched on a SHA-256 hash of the Reply-To token;
-- the token itself is kept only encrypted (bound to the row) so recruiter replies reuse it.
CREATE TABLE IF NOT EXISTS mail_threads (
    id                UUID          PRIMARY KEY,
    tenant_id         UUID          NOT NULL,
    submittal_id      UUID          NOT NULL REFERENCES submittals (id) ON DELETE CASCADE,
    token_hash        VARCHAR(64)   NOT NULL,
    token_enc         TEXT          NOT NULL,
    sender_user_id    UUID          NOT NULL,
    client_email      VARCHAR(254)  NOT NULL,
    client_name       VARCHAR(120),
    subject           VARCHAR(200),
    created_at        TIMESTAMPTZ   NOT NULL DEFAULT now(),
    last_outbound_at  TIMESTAMPTZ   NOT NULL,
    CONSTRAINT uq_mail_thread_token UNIQUE (token_hash)
);
CREATE INDEX IF NOT EXISTS idx_mail_threads_submittal ON mail_threads (tenant_id, submittal_id);

-- Every message sent or received, and calls a recruiter logged. Bodies are purged after 90 days
-- (MailRetentionJob); routing, timing and the decision stay.
CREATE TABLE IF NOT EXISTS mail_messages (
    id                   UUID          PRIMARY KEY,
    tenant_id            UUID          NOT NULL,
    thread_id            UUID          REFERENCES mail_threads (id) ON DELETE CASCADE,
    submittal_id         UUID          REFERENCES submittals (id) ON DELETE CASCADE,
    direction            VARCHAR(8)    NOT NULL,
    route                VARCHAR(12)   NOT NULL,
    message_id           VARCHAR(998),
    dedup_key            VARCHAR(128),
    in_reply_to          VARCHAR(998),
    references_ids       TEXT,
    from_address         VARCHAR(254),
    from_name            VARCHAR(200),
    to_addresses         TEXT,
    subject              VARCHAR(998),
    body_text            TEXT,
    attachments          JSONB,
    auth                 JSONB,
    auto_submitted       BOOLEAN       NOT NULL DEFAULT false,
    bounce               BOOLEAN       NOT NULL DEFAULT false,
    at                   TIMESTAMPTZ   NOT NULL,
    created_by_user_id   UUID,
    proposal_status      VARCHAR(8),
    proposal_decision    VARCHAR(12),
    proposal_reason      VARCHAR(16),
    proposal_confidence  NUMERIC(4, 3),
    proposal_span        TEXT,
    proposal_artifact_id UUID,
    resolution           VARCHAR(16),
    resolved_at          TIMESTAMPTZ,
    resolved_by_user_id  UUID,
    body_purged_at       TIMESTAMPTZ,
    created_at           TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT chk_mail_message_direction CHECK (direction IN ('OUTBOUND', 'INBOUND')),
    CONSTRAINT chk_mail_message_route CHECK (route IN ('OUTBOUND', 'COPY', 'THREAD', 'SENDER', 'FORWARDING', 'REVIEW', 'CALL')),
    CONSTRAINT chk_mail_message_proposal CHECK (proposal_status IS NULL OR proposal_status IN ('PENDING', 'READY', 'NONE')),
    CONSTRAINT chk_mail_message_resolution CHECK (resolution IS NULL OR resolution IN ('CONFIRMED', 'DISMISSED', 'NOT_A_DECISION'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mail_message_dedup ON mail_messages (tenant_id, dedup_key) WHERE dedup_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_mail_messages_message_id ON mail_messages (tenant_id, message_id);
CREATE INDEX IF NOT EXISTS idx_mail_messages_submittal ON mail_messages (tenant_id, submittal_id, at DESC);
CREATE INDEX IF NOT EXISTS idx_mail_messages_open ON mail_messages (tenant_id, at DESC)
    WHERE direction = 'INBOUND' AND resolution IS NULL;
CREATE INDEX IF NOT EXISTS idx_mail_messages_purge ON mail_messages (at) WHERE body_purged_at IS NULL;

-- One row per decision recorded on a submittal, however it arrived, for the capture audit.
CREATE TABLE IF NOT EXISTS submittal_decisions (
    id                      UUID          PRIMARY KEY,
    tenant_id               UUID          NOT NULL,
    submittal_id            UUID          NOT NULL REFERENCES submittals (id) ON DELETE CASCADE,
    decision                VARCHAR(12)   NOT NULL,
    pass_reason             VARCHAR(16),
    channel                 VARCHAR(16)   NOT NULL,
    received_at             TIMESTAMPTZ   NOT NULL,
    captured_at             TIMESTAMPTZ   NOT NULL DEFAULT now(),
    queue_zone              VARCHAR(64)   NOT NULL DEFAULT 'UTC',
    mail_message_id         UUID          REFERENCES mail_messages (id) ON DELETE SET NULL,
    captured_by_user_id     UUID,
    wrong_match             BOOLEAN       NOT NULL DEFAULT false,
    wrong_match_at          TIMESTAMPTZ,
    wrong_match_by_user_id  UUID,
    note                    VARCHAR(280),
    CONSTRAINT chk_submittal_decision CHECK (decision IN ('INTERVIEW', 'PASS', 'QUESTION')),
    CONSTRAINT chk_submittal_decision_channel
        CHECK (channel IN ('thread_reply', 'from_reply', 'forwarded', 'phone', 'link', 'other'))
);
CREATE INDEX IF NOT EXISTS idx_submittal_decisions_submittal ON submittal_decisions (tenant_id, submittal_id, captured_at DESC);
CREATE INDEX IF NOT EXISTS idx_submittal_decisions_tenant ON submittal_decisions (tenant_id, captured_at);

-- The worker proposes a decision from a client's reply; a person confirms it.
ALTER TABLE ai_artifacts DROP CONSTRAINT chk_ai_artifact_kind;
ALTER TABLE ai_artifacts ADD CONSTRAINT chk_ai_artifact_kind
    CHECK (kind IN (
        'RESUME_VARIANT','COVER_LETTER','CANDIDATE_SUMMARY',
        'MATCH_EXPLANATION','INTERVIEW_QA','REJECTION_EMAIL',
        'SCREENING_QUESTIONS','SHORTLIST_RECOMMENDATION','CANDIDATE_UPDATE','CALL_NOTE',
        'CLIENT_REPLY_DECISION'
    ));
ALTER TABLE ai_artifacts DROP CONSTRAINT chk_ai_artifact_subject_type;
ALTER TABLE ai_artifacts ADD CONSTRAINT chk_ai_artifact_subject_type
    CHECK (subject_entity_type IN (
        'CANDIDATE_PROFILE','APPLICATION','JOB','RESUME','INTERVIEW','INBOUND_MAIL'
    ));
