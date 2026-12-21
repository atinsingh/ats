-- Why the client passed. Null on passes recorded before this existed, and on every other status.
ALTER TABLE submittals ADD COLUMN IF NOT EXISTS pass_reason VARCHAR(16);
ALTER TABLE submittals ADD CONSTRAINT chk_submittal_pass_reason CHECK (
    pass_reason IS NULL OR pass_reason IN ('SKILLS','PAY','LOCATION','TIMING','FIT','NOT_SAID'));
