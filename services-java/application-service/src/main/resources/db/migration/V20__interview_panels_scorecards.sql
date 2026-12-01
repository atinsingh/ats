-- Interview panels and kit scorecards (IATS-241).
-- interview_interviewers: who is on each interview's panel. A panel member sees colleagues'
-- scorecards for that interview only after submitting their own, so first impressions stay
-- independent. kit_id on a scorecard records which kit (and so which rubric) it was scored on.

CREATE TABLE IF NOT EXISTS interview_interviewers (
    id            UUID         PRIMARY KEY,
    tenant_id     UUID         NOT NULL,
    interview_id  UUID         NOT NULL REFERENCES interviews (id),
    user_id       UUID         NOT NULL,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT uq_interview_interviewer UNIQUE (interview_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_interview_interviewers_user ON interview_interviewers (tenant_id, user_id);

ALTER TABLE interview_feedback ADD COLUMN IF NOT EXISTS kit_id UUID REFERENCES interview_kits (id);
CREATE INDEX IF NOT EXISTS idx_interview_feedback_interviewer
    ON interview_feedback (tenant_id, interview_id, interviewer_user_id);
