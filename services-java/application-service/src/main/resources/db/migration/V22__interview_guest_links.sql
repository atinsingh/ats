-- Client interviewers (IATS-243). A staffing firm's client (the hiring manager) joins an
-- interview and scores it through a private link, without an Insyght account. Only a SHA-256
-- hash of the link's token is stored. We keep the guest's name and organisation for the
-- debrief, not their email. Guests never see anyone else's scorecard.

CREATE TABLE IF NOT EXISTS interview_guest_links (
    id                  UUID          PRIMARY KEY,
    tenant_id           UUID          NOT NULL,
    interview_id        UUID          NOT NULL REFERENCES interviews (id),
    guest_name          VARCHAR(120)  NOT NULL,
    guest_organization  VARCHAR(120),
    token_hash          VARCHAR(64)   NOT NULL,
    expires_at          TIMESTAMPTZ   NOT NULL,
    revoked_at          TIMESTAMPTZ,
    created_at          TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ   NOT NULL DEFAULT now(),
    created_by_user_id  UUID,
    updated_by_user_id  UUID,
    version             BIGINT        NOT NULL DEFAULT 0,
    CONSTRAINT uq_interview_guest_token UNIQUE (token_hash)
);
CREATE INDEX IF NOT EXISTS idx_interview_guest_interview ON interview_guest_links (tenant_id, interview_id);

-- A scorecard is by a signed-in user or by a guest link, never neither.
ALTER TABLE interview_feedback ALTER COLUMN interviewer_user_id DROP NOT NULL;
ALTER TABLE interview_feedback ADD COLUMN IF NOT EXISTS guest_link_id UUID REFERENCES interview_guest_links (id);
ALTER TABLE interview_feedback ADD CONSTRAINT chk_interview_feedback_author
    CHECK (interviewer_user_id IS NOT NULL OR guest_link_id IS NOT NULL);
