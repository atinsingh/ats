-- Interview kits (IATS-240). A kit is one interview round: its focus areas, the questions to ask
-- and a 1 to 4 rubric with written anchors, so every interviewer scores the same things the same
-- way. Kits with a job_id form that job's interview loop, ordered by position. Kits without a
-- job_id are the firm's library and are copied into a job, never shared by reference.

CREATE TABLE IF NOT EXISTS interview_kits (
    id                  UUID          PRIMARY KEY,
    tenant_id           UUID          NOT NULL,
    job_id              UUID,
    name                VARCHAR(120)  NOT NULL,
    position            INTEGER       NOT NULL DEFAULT 0,
    interview_type      VARCHAR(32)   NOT NULL,
    duration_minutes    INTEGER       NOT NULL,
    -- [{key, name, description, questions[], rubric{"1".."4"}}], validated by InterviewKitService.
    focus_areas         JSONB         NOT NULL DEFAULT '[]'::jsonb,
    archived_at         TIMESTAMPTZ,
    created_at          TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ   NOT NULL DEFAULT now(),
    created_by_user_id  UUID,
    updated_by_user_id  UUID,
    version             BIGINT        NOT NULL DEFAULT 0,
    CONSTRAINT chk_interview_kit_type     CHECK (interview_type IN ('PHONE','VIDEO','ONSITE','TECHNICAL','PANEL')),
    CONSTRAINT chk_interview_kit_duration CHECK (duration_minutes BETWEEN 10 AND 480)
);
CREATE INDEX IF NOT EXISTS idx_interview_kits_job     ON interview_kits (tenant_id, job_id, position);
CREATE INDEX IF NOT EXISTS idx_interview_kits_library ON interview_kits (tenant_id) WHERE job_id IS NULL;

-- The kit an interview follows. Optional: interviews booked before kits existed have none.
ALTER TABLE interviews ADD COLUMN IF NOT EXISTS kit_id UUID REFERENCES interview_kits (id);
