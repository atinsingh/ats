-- IATS-244: Bullhorn two-way sync. Which Insyght record is which Bullhorn record, the last status
-- each side was told (so a change echoed back is not sent again), and the event poller's state.
CREATE TABLE bullhorn_links (
    tenant_id    UUID         NOT NULL,
    entity       VARCHAR(40)  NOT NULL,
    local_id     UUID         NOT NULL,
    bullhorn_id  BIGINT       NOT NULL,
    last_status  VARCHAR(80),
    synced_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, entity, local_id),
    CONSTRAINT uq_bullhorn_links_remote UNIQUE (tenant_id, entity, bullhorn_id),
    CONSTRAINT chk_bullhorn_links_entity CHECK (entity IN (
        'Candidate','JobOrder','JobSubmission','Placement','ClientCorporation','ClientContact'))
);

CREATE TABLE bullhorn_sync_state (
    tenant_id        UUID PRIMARY KEY,
    subscribed_at    TIMESTAMPTZ,
    last_run_at      TIMESTAMPTZ,
    last_request_id  BIGINT,
    events_applied   BIGINT       NOT NULL DEFAULT 0,
    events_skipped   BIGINT       NOT NULL DEFAULT 0,
    last_error       VARCHAR(300)
);

-- Submittal changes waiting to be sent to Bullhorn. Written in the same transaction as the change,
-- so nothing is lost if Bullhorn is down; the poller sends them.
CREATE TABLE bullhorn_pending (
    tenant_id     UUID         NOT NULL,
    submittal_id  UUID         NOT NULL,
    queued_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, submittal_id)
);
