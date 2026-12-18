-- IATS-257: a job's requirements as plain statements a recruiter can check a resume against.
-- ESSENTIAL vs PREFERRED keeps must-haves apart from wishes. "terms" are the words the evidence
-- finder looks for; "qualifier" narrows what counts (production use, minimum years).
-- Jobs without rows fall back to their skills list, so nothing existing changes.
CREATE TABLE job_requirements (
    id             UUID         PRIMARY KEY,
    tenant_id      UUID         NOT NULL,
    job_id         UUID         NOT NULL,
    position       INTEGER      NOT NULL,
    req_key        VARCHAR(128) NOT NULL,
    text           TEXT         NOT NULL,
    kind           VARCHAR(16)  NOT NULL,
    terms          TEXT[]       NOT NULL DEFAULT ARRAY[]::TEXT[],
    qualifier      VARCHAR(16)  NOT NULL DEFAULT 'NONE',
    min_years      NUMERIC(4,1),
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_by_user_id UUID,
    CONSTRAINT chk_job_requirement_kind CHECK (kind IN ('ESSENTIAL','PREFERRED')),
    CONSTRAINT chk_job_requirement_qualifier CHECK (qualifier IN ('NONE','PRODUCTION','YEARS')),
    CONSTRAINT chk_job_requirement_text CHECK (char_length(text) BETWEEN 1 AND 500)
);
CREATE UNIQUE INDEX ux_job_requirements_key ON job_requirements (tenant_id, job_id, req_key);
CREATE INDEX idx_job_requirements_job ON job_requirements (tenant_id, job_id, position);
