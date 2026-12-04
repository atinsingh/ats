-- IATS-249: each recruiter's own Microsoft 365 mailbox, connected with delegated OAuth.
-- The refresh token is encrypted (AES-GCM) with a key from the secret store; the access
-- token is never stored.
CREATE TABLE m365_connections (
    tenant_id          UUID         NOT NULL,
    user_id            UUID         NOT NULL,
    mailbox            VARCHAR(320) NOT NULL,
    refresh_token_enc  TEXT         NOT NULL,
    connected_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, user_id)
);

-- One send per approved draft. Holds no address or text, only that it went and who sent it.
CREATE TABLE m365_sent (
    tenant_id    UUID        NOT NULL,
    artifact_id  UUID        NOT NULL,
    user_id      UUID        NOT NULL,
    sent_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, artifact_id)
);
