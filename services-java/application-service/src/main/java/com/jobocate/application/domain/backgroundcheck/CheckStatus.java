package com.jobocate.application.domain.backgroundcheck;

import java.util.EnumSet;
import java.util.Set;

/** Where an order stands. Partner statuses are mapped onto these by each adapter. */
public enum CheckStatus {
    /** Saved, partner call in flight. */
    ORDERING,
    /** The partner refused or could not be reached; nothing was ordered. */
    ORDER_FAILED,
    /** The partner invited the candidate, who has not submitted yet. */
    INVITED,
    IN_PROGRESS,
    /** The candidate or the firm must do something at the partner before it continues. */
    ACTION_REQUIRED,
    COMPLETE,
    CANCELLED,
    /** The candidate did not submit before the invite expired. */
    EXPIRED;

    public static final Set<CheckStatus> OPEN = EnumSet.of(ORDERING, INVITED, IN_PROGRESS, ACTION_REQUIRED);

    public boolean isOpen() {
        return OPEN.contains(this);
    }
}
