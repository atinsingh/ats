-- IATS-216: which service reported the event.
ALTER TABLE audit_events ADD COLUMN source VARCHAR(64);
