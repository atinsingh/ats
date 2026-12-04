package com.jobocate.application.domain.backgroundcheck;

/**
 * What a firm can ask a partner to check. Partner-neutral: each adapter maps a kind to its own
 * product codes. Credit checks are left out on purpose; most staffing roles don't justify them and
 * several jurisdictions restrict them.
 */
public enum CheckKind {
    IDENTITY,
    CRIMINAL_CANADA,
    CRIMINAL_US,
    EMPLOYMENT,
    EDUCATION,
    REFERENCES,
    DRIVING_RECORD;

    /** Criminal record checks; fair-chance rules apply to these. */
    public boolean isCriminal() {
        return this == CRIMINAL_CANADA || this == CRIMINAL_US;
    }
}
