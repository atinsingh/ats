-- Candidate self-scheduling (IATS-242). A recruiter offers time slots; the candidate opens a
-- private link and books, reschedules or declines. Only a SHA-256 hash of the link's token is
-- stored, so a database read never yields a working link. The tenant always comes from this row,
-- never from the candidate's request.

CREATE TABLE IF NOT EXISTS interview_booking_links (
    id                   UUID          PRIMARY KEY,
    tenant_id            UUID          NOT NULL,
    application_id       UUID          NOT NULL REFERENCES applications (id),
    job_id               UUID          NOT NULL,
    kit_id               UUID          REFERENCES interview_kits (id),
    interview_type       VARCHAR(32)   NOT NULL,
    duration_minutes     INTEGER       NOT NULL,
    location             TEXT,
    -- Comma-separated user ids put on the panel when the candidate books.
    panel_user_ids       TEXT,
    token_hash           VARCHAR(64)   NOT NULL,
    status               VARCHAR(24)   NOT NULL DEFAULT 'OPEN',
    expires_at           TIMESTAMPTZ   NOT NULL,
    interview_id         UUID          REFERENCES interviews (id),
    candidate_time_zone  VARCHAR(64),
    booked_at            TIMESTAMPTZ,
    created_at           TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ   NOT NULL DEFAULT now(),
    created_by_user_id   UUID,
    updated_by_user_id   UUID,
    version              BIGINT        NOT NULL DEFAULT 0,
    CONSTRAINT uq_interview_booking_token UNIQUE (token_hash),
    CONSTRAINT chk_interview_booking_status CHECK (status IN ('OPEN','BOOKED','DECLINED','WITHDRAWN')),
    CONSTRAINT chk_interview_booking_type   CHECK (interview_type IN ('PHONE','VIDEO','ONSITE','TECHNICAL','PANEL')),
    CONSTRAINT chk_interview_booking_length CHECK (duration_minutes BETWEEN 10 AND 480)
);
CREATE INDEX IF NOT EXISTS idx_interview_booking_app ON interview_booking_links (tenant_id, application_id);

CREATE TABLE IF NOT EXISTS interview_booking_slots (
    id          UUID         PRIMARY KEY,
    link_id     UUID         NOT NULL REFERENCES interview_booking_links (id),
    tenant_id   UUID         NOT NULL,
    starts_at   TIMESTAMPTZ  NOT NULL,
    CONSTRAINT uq_interview_booking_slot UNIQUE (link_id, starts_at)
);
