-- IATS-273 review fixes.
-- A wrong-match correction restores what the submittal was before the decision.
ALTER TABLE submittal_decisions ADD COLUMN IF NOT EXISTS previous_status VARCHAR(20);
ALTER TABLE submittal_decisions ADD COLUMN IF NOT EXISTS previous_pass_reason VARCHAR(16);
ALTER TABLE submittal_decisions ADD COLUMN IF NOT EXISTS previous_note VARCHAR(280);
ALTER TABLE submittal_decisions ADD COLUMN IF NOT EXISTS reverted_at TIMESTAMPTZ;

-- A reply taken off a submittal by a wrong-match correction is never offered for one click again.
ALTER TABLE mail_messages ADD COLUMN IF NOT EXISTS reassigned BOOLEAN NOT NULL DEFAULT false;
-- Replay guard for one click: the matched address is in the signed To/Cc, and the header Date.
ALTER TABLE mail_messages ADD COLUMN IF NOT EXISTS addressed_in_header BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE mail_messages ADD COLUMN IF NOT EXISTS header_date TIMESTAMPTZ;
-- Outbound delivery state: QUEUED until the relay accepts it, then SENT (or FAILED after retries).
ALTER TABLE mail_messages ADD COLUMN IF NOT EXISTS delivery_status VARCHAR(10);

-- Each preview approval can send once.
CREATE TABLE IF NOT EXISTS mail_send_approvals (
    mac_hash   VARCHAR(64)  PRIMARY KEY,
    tenant_id  UUID         NOT NULL,
    used_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- Signed messages waiting for the relay. Written in the same transaction as the send record and
-- delivered after commit, with retries; the bytes are deleted once the relay accepts them.
CREATE TABLE IF NOT EXISTS mail_outbox (
    id               UUID          PRIMARY KEY,
    tenant_id        UUID          NOT NULL,
    mail_message_id  UUID          NOT NULL REFERENCES mail_messages (id) ON DELETE CASCADE,
    envelope_from    VARCHAR(254)  NOT NULL,
    recipients       TEXT          NOT NULL,
    raw              BYTEA,
    attempts         INT           NOT NULL DEFAULT 0,
    next_attempt_at  TIMESTAMPTZ   NOT NULL DEFAULT now(),
    last_error       VARCHAR(200),
    sent_at          TIMESTAMPTZ,
    failed_at        TIMESTAMPTZ,
    created_at       TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_mail_outbox_due ON mail_outbox (next_attempt_at) WHERE sent_at IS NULL AND failed_at IS NULL;

-- The client's address on a thread is purged with message bodies after retention.
ALTER TABLE mail_threads ALTER COLUMN client_email DROP NOT NULL;
