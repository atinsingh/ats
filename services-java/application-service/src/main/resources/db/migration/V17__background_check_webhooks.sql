-- Partner webhook deliveries already applied (IATS-231). Partners retry and may deliver out of
-- order; each delivery re-reads the partner's current case, and this table drops repeats.
-- Holds ids only; no payloads.
CREATE TABLE IF NOT EXISTS background_check_webhook_events (
    provider      VARCHAR(32)  NOT NULL,
    event_id      VARCHAR(128) NOT NULL,
    received_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    PRIMARY KEY (provider, event_id)
);
CREATE INDEX IF NOT EXISTS idx_bgc_webhook_received ON background_check_webhook_events (received_at);
