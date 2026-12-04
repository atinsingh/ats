-- Resume intake: every resume a firm receives keeps where it came from and when.
--   * resumes.source         how the resume arrived (candidate upload, apply link, job board, email, import)
--   * resumes.source_detail  free label such as the board name or campaign ("indeed", "linkedin")
--   * resumes.job_id         the job it was received for, when there was one
--   * resumes.received_at    when the firm received it (drives retention later)
--   * resumes.content_sha256 hash of the file bytes, for duplicate and fraud checks later
-- consent_records can now belong to an applicant with no user account (candidate profile only),
-- and gains AI_SCREENING_NOTICE: the applicant was told AI helps screen and a person decides.

ALTER TABLE resumes
    ADD COLUMN source         VARCHAR(32)  NOT NULL DEFAULT 'CANDIDATE_UPLOAD',
    ADD COLUMN source_detail  VARCHAR(128),
    ADD COLUMN job_id         UUID,
    ADD COLUMN received_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    ADD COLUMN content_sha256 VARCHAR(64),
    ADD CONSTRAINT chk_resume_source
        CHECK (source IN ('CANDIDATE_UPLOAD','APPLY_LINK','JOB_BOARD','EMAIL','IMPORT'));

CREATE INDEX idx_resumes_tenant_received ON resumes (tenant_id, received_at DESC);
CREATE INDEX idx_resumes_tenant_sha256   ON resumes (tenant_id, content_sha256)
    WHERE content_sha256 IS NOT NULL;

ALTER TABLE consent_records
    ALTER COLUMN user_id DROP NOT NULL,
    ADD CONSTRAINT chk_consent_subject
        CHECK (user_id IS NOT NULL OR candidate_profile_id IS NOT NULL);

ALTER TABLE consent_records DROP CONSTRAINT chk_consent_kind;
ALTER TABLE consent_records
    ADD CONSTRAINT chk_consent_kind
        CHECK (consent_kind IN (
            'SEARCHABLE','AI_TOOLS','MARKETING','DATA_PROCESSING_TOS','AI_SCREENING_NOTICE'));

CREATE INDEX idx_consent_profile_kind_recent
    ON consent_records (candidate_profile_id, consent_kind, recorded_at DESC)
    WHERE candidate_profile_id IS NOT NULL;
