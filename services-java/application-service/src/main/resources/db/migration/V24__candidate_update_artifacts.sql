-- IATS-238: weekly status updates to candidates whose submittal is with a client, drafted for a
-- person to approve. Nothing is sent without that approval.
ALTER TABLE ai_artifacts DROP CONSTRAINT chk_ai_artifact_kind;
ALTER TABLE ai_artifacts ADD CONSTRAINT chk_ai_artifact_kind
    CHECK (kind IN (
        'RESUME_VARIANT','COVER_LETTER','CANDIDATE_SUMMARY',
        'MATCH_EXPLANATION','INTERVIEW_QA','REJECTION_EMAIL',
        'SCREENING_QUESTIONS','SHORTLIST_RECOMMENDATION','CANDIDATE_UPDATE'
    ));
