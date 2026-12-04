package com.jobocate.application.domain.backgroundcheck;

/** A person's decision on a completed check. Never set by the partner or by AI. */
public enum CheckDecision {
    PROCEED,
    ADVERSE_ACTION
}
