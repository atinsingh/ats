-- IATS-237: the pay rate offered with a submittal, so its margin is checked before it goes out.
ALTER TABLE submittals
    ADD COLUMN pay_rate NUMERIC(10,2),
    ADD CONSTRAINT chk_submittal_pay_rate CHECK (pay_rate IS NULL OR pay_rate >= 0);
