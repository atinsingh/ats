-- Adverse action on a background check (IATS-232). A person decides, in order:
-- pre-adverse notice (with a copy of the report and a summary of rights) -> waiting period ->
-- any dispute -> final notice. Nothing here moves the application.
ALTER TABLE background_check_orders
    ADD COLUMN IF NOT EXISTS decision              VARCHAR(24),
    ADD COLUMN IF NOT EXISTS adverse_stage         VARCHAR(24),
    ADD COLUMN IF NOT EXISTS pre_notice_sent_at    TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS wait_until            TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS dispute_opened_at     TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS final_notice_sent_at  TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS notice_channel        VARCHAR(16),
    -- The person's individualized assessment (job relevance, time passed, rehabilitation).
    -- Personal text: cleared when the candidate is erased.
    ADD COLUMN IF NOT EXISTS assessment_note       VARCHAR(4000),
    ADD COLUMN IF NOT EXISTS decided_at            TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS decided_by_user_id    UUID;

ALTER TABLE background_check_orders
    ADD CONSTRAINT chk_bgc_decision CHECK (decision IS NULL OR decision IN ('PROCEED','ADVERSE_ACTION')),
    ADD CONSTRAINT chk_bgc_adverse_stage CHECK (adverse_stage IS NULL OR adverse_stage IN
        ('PRE_NOTICE_SENT','DISPUTED','FINAL_NOTICE_SENT','WITHDRAWN')),
    ADD CONSTRAINT chk_bgc_notice_channel CHECK (notice_channel IS NULL OR notice_channel IN
        ('EMAIL','MAIL','IN_PERSON'));

CREATE INDEX IF NOT EXISTS idx_bgc_tenant_adverse
    ON background_check_orders (tenant_id, wait_until) WHERE adverse_stage IN ('PRE_NOTICE_SENT','DISPUTED');
