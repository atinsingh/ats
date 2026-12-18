-- IATS-245: notes from a recruiter's call, turned into a structured note for the recruiter to
-- approve before it is kept on the candidate's record.
ALTER TABLE ai_artifacts DROP CONSTRAINT chk_ai_artifact_kind;
ALTER TABLE ai_artifacts ADD CONSTRAINT chk_ai_artifact_kind
    CHECK (kind IN (
        'RESUME_VARIANT','COVER_LETTER','CANDIDATE_SUMMARY',
        'MATCH_EXPLANATION','INTERVIEW_QA','REJECTION_EMAIL',
        'SCREENING_QUESTIONS','SHORTLIST_RECOMMENDATION','CANDIDATE_UPDATE','CALL_NOTE'
    ));
