package com.jobocate.application.domain.backgroundcheck;

/** Where adverse action stands on a check (IATS-232). Every step is taken by a person. */
public enum AdverseStage {
    /** The candidate has the pre-adverse notice, report copy and summary of rights; waiting period running. */
    PRE_NOTICE_SENT,
    /** The candidate disputes the report; the final notice is blocked until it is resolved. */
    DISPUTED,
    /** Final notice sent. The decision is recorded; the application still moves only when a person moves it. */
    FINAL_NOTICE_SENT,
    /** A person decided to proceed with the candidate after all. */
    WITHDRAWN
}
