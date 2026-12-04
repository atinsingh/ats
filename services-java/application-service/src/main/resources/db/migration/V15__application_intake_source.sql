-- Applications that arrive through the firm's public apply link or a job board keep where they
-- came from: APPLY_LINK joins the sources, and source_detail holds the board or campaign label
-- (for example "indeed").

ALTER TABLE applications DROP CONSTRAINT chk_application_source;
ALTER TABLE applications
    ADD CONSTRAINT chk_application_source
        CHECK (source IN ('DIRECT','JOB_BOARD','IMPORT','REFERRAL','APPLY_LINK'));

ALTER TABLE applications ADD COLUMN source_detail VARCHAR(128);
