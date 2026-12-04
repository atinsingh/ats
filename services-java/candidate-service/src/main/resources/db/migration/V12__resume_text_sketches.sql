-- IATS-223: near-duplicate resume text across different people in the same firm.
-- Each parsed resume keeps a bottom-k MinHash sketch of its 5-word shingles (at most 64 hashes).
-- Two resumes sharing most of their sketch carry mostly the same text. Hashes only: no text is kept
-- here, and rows go with the resume (cascade) on erasure or purge.
CREATE TABLE resume_text_sketches (
    resume_id            UUID   NOT NULL REFERENCES resumes (id) ON DELETE CASCADE,
    tenant_id            UUID   NOT NULL,
    candidate_profile_id UUID   NOT NULL,
    h                    BIGINT NOT NULL,
    PRIMARY KEY (resume_id, h)
);

CREATE INDEX idx_resume_text_sketches_tenant_h ON resume_text_sketches (tenant_id, h);

-- Resumes too short to sketch, so the start-up backfill does not revisit them.
CREATE TABLE resume_text_sketch_skips (
    resume_id UUID PRIMARY KEY REFERENCES resumes (id) ON DELETE CASCADE
);
