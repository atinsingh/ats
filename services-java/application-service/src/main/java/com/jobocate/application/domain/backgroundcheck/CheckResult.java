package com.jobocate.application.domain.backgroundcheck;

/**
 * The partner's overall result level, once every check is closed. It is information for a person:
 * no result moves an application, rejects a candidate or starts adverse action on its own.
 */
public enum CheckResult {
    CLEAR,
    /** Something in the report needs a person to read it. */
    REVIEW,
    /** The partner scored it against the firm's criteria and it did not meet them. Still a person's call. */
    CRITERIA_NOT_MET,
    /** The partner restricts the results; read them at the partner. */
    RESTRICTED,
    NOT_APPLICABLE;

    /** Results a person may start adverse action on. */
    public boolean allowsAdverseAction() {
        return this == REVIEW || this == CRITERIA_NOT_MET;
    }
}
