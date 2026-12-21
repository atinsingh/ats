-- What someone at the firm promised to do next about a candidate or a client, and by when.
CREATE TABLE IF NOT EXISTS next_steps (
    id            UUID         PRIMARY KEY,
    tenant_id     UUID         NOT NULL,
    subject_type  VARCHAR(16)  NOT NULL CHECK (subject_type IN ('CANDIDATE','CLIENT')),
    subject_id    UUID         NOT NULL,
    body          VARCHAR(200) NOT NULL,
    due_on        DATE         NOT NULL,
    owner_user_id UUID         NOT NULL,
    created_by    UUID         NOT NULL,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    done_at       TIMESTAMPTZ,
    done_by       UUID
);
CREATE INDEX IF NOT EXISTS idx_next_steps_owner_open ON next_steps (tenant_id, owner_user_id, due_on) WHERE done_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_next_steps_subject ON next_steps (tenant_id, subject_type, subject_id);
