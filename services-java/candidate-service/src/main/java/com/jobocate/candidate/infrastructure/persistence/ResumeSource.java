package com.jobocate.candidate.infrastructure.persistence;

/** How a resume reached the firm. Mirrors {@code chk_resume_source}. */
public enum ResumeSource {
    /** The candidate uploaded it from their own account. */
    CANDIDATE_UPLOAD,
    /** Sent through the firm's public apply link for a job. */
    APPLY_LINK,
    /** Arrived from a job board (the board name goes in source detail). */
    JOB_BOARD,
    /** Sent to a job inbox by email. */
    EMAIL,
    /** Brought in from the firm's archive or another system. */
    IMPORT
}
