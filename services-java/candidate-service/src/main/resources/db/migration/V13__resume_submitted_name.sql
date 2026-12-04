-- IATS-224: the name typed with each submission. Intake reuses a profile by email; when the typed
-- name differs from the profile's, Trust shows it instead of silently dropping it.
ALTER TABLE resumes ADD COLUMN submitted_name VARCHAR(200);
