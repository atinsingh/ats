-- IATS-257: application review workspace.
--   * application_requirement_checks: one recruiter decision per job requirement per application,
--     linked to the exact resume passage it rests on, or to a question to clarify.
--   * application_notes.visibility: TEAM notes are read by the firm's recruiters; PRIVATE notes only
--     by their author. Existing notes stay TEAM.
-- Additive only: rolling back the code leaves these unused.

CREATE TABLE application_requirement_checks (
    id                  UUID         PRIMARY KEY,
    tenant_id           UUID         NOT NULL,
    application_id      UUID         NOT NULL,
    requirement_key     VARCHAR(128) NOT NULL,
    requirement_text    TEXT         NOT NULL,
    status              VARCHAR(16)  NOT NULL,
    resume_id           UUID,
    evidence_quote      TEXT,
    evidence_start      INTEGER,
    evidence_end        INTEGER,
    question_text       TEXT,
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
    created_by_user_id  UUID,
    updated_by_user_id  UUID,
    version             BIGINT       NOT NULL DEFAULT 0,
    CONSTRAINT chk_requirement_check_status
        CHECK (status IN ('OPEN','VERIFIED','CLARIFY','NOT_SHOWN')),
    CONSTRAINT chk_requirement_check_span
        CHECK ((evidence_start IS NULL AND evidence_end IS NULL)
            OR (evidence_start >= 0 AND evidence_end > evidence_start)),
    CONSTRAINT chk_requirement_check_question_len CHECK (char_length(question_text) <= 600),
    CONSTRAINT chk_requirement_check_quote_len CHECK (char_length(evidence_quote) <= 2000)
);

CREATE UNIQUE INDEX ux_requirement_checks_app_key
    ON application_requirement_checks (tenant_id, application_id, requirement_key);

ALTER TABLE application_notes
    ADD COLUMN IF NOT EXISTS visibility VARCHAR(16) NOT NULL DEFAULT 'TEAM';
ALTER TABLE application_notes
    ADD CONSTRAINT chk_application_note_visibility CHECK (visibility IN ('TEAM','PRIVATE'));
ALTER TABLE application_notes
    ADD CONSTRAINT chk_application_note_len CHECK (char_length(body_md) <= 10000);

-- Requirement decisions get their own timeline entry type.
ALTER TABLE application_timeline_entries DROP CONSTRAINT chk_timeline_entry_type;
ALTER TABLE application_timeline_entries ADD CONSTRAINT chk_timeline_entry_type
    CHECK (entry_type IN (
        'STATUS_CHANGE','STAGE_MOVE','NOTE_ADDED','TAG_ADDED','TAG_REMOVED',
        'RATING_ADDED','RESUME_REPLACED','INTERVIEW_SCHEDULED','INTERVIEW_RESCHEDULED',
        'INTERVIEW_CANCELLED','INTERVIEW_FEEDBACK_SUBMITTED','OFFER_SENT','OFFER_ACCEPTED',
        'OFFER_DECLINED','REJECTED','WITHDRAWN','HIRED','EXPIRED','APPLIED','AI_ARTIFACT_LINKED',
        'REQUIREMENT_CHECKED'
    ));
