-- IATS-202: candidate access and deletion requests (PIPEDA, Quebec Law 25, GDPR).
-- One row per request. After an erasure the row keeps only ids, dates and who handled it, as proof
-- that the request was answered; the requester's contact and the note are cleared.

CREATE TABLE privacy_requests (
    id                    UUID          PRIMARY KEY,
    tenant_id             UUID          NOT NULL,
    candidate_profile_id  UUID          NOT NULL,
    kind                  VARCHAR(16)   NOT NULL,
    status                VARCHAR(16)   NOT NULL DEFAULT 'OPEN',
    requester_contact     VARCHAR(320),
    note                  VARCHAR(1000),
    received_at           TIMESTAMPTZ   NOT NULL,
    due_at                TIMESTAMPTZ   NOT NULL,
    completed_at          TIMESTAMPTZ,
    created_by_user_id    UUID,
    handled_by_user_id    UUID,
    created_at            TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT chk_privacy_request_kind   CHECK (kind IN ('ACCESS', 'DELETION')),
    CONSTRAINT chk_privacy_request_status CHECK (status IN ('OPEN', 'COMPLETED', 'DECLINED'))
);

CREATE INDEX idx_privacy_requests_tenant_due ON privacy_requests (tenant_id, status, due_at);
CREATE INDEX idx_privacy_requests_candidate  ON privacy_requests (tenant_id, candidate_profile_id);
