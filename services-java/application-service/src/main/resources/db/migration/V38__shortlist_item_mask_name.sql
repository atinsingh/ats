-- IATS-271: on an initials-only link, the name the recruiter typed for the person, kept so every
-- later text (an answer to the client's question) is masked against it as well as the name on
-- record. Server-side only: never returned to the client. Erasing the person deletes their shortlist
-- items in every case, including when a placement keeps the submittal (CandidateErasureService).
ALTER TABLE client_shortlist_items ADD COLUMN IF NOT EXISTS mask_name VARCHAR(160);
