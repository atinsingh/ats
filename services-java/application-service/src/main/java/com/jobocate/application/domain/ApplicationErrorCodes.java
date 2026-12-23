package com.jobocate.application.domain;

/** Stable codes for the {@code error.code} field on the canonical error envelope. */
public final class ApplicationErrorCodes {

    public static final String JOB_NOT_PUBLISHED = "JOB_NOT_PUBLISHED";
    public static final String JOB_CLOSED = "JOB_CLOSED";
    public static final String APPLICATION_DUPLICATE = "APPLICATION_DUPLICATE";
    public static final String APPLICATION_NOT_FOUND = "APPLICATION_NOT_FOUND";
    public static final String INVALID_STATE_TRANSITION = "INVALID_STATE_TRANSITION";
    public static final String OPTIMISTIC_LOCK_CONFLICT = "OPTIMISTIC_LOCK_CONFLICT";
    public static final String IDEMPOTENCY_KEY_REUSED = "IDEMPOTENCY_KEY_REUSED";
    public static final String VALIDATION_FAILED = "VALIDATION_FAILED";
    public static final String CANDIDATE_NOT_FOUND = "CANDIDATE_NOT_FOUND";
    public static final String FORBIDDEN_TENANT_SCOPE = "FORBIDDEN_TENANT_SCOPE";

    public static final String INTERVIEW_NOT_FOUND = "INTERVIEW_NOT_FOUND";
    public static final String INTERVIEW_INVALID_STATE = "INTERVIEW_INVALID_STATE";
    public static final String INTERVIEW_KIT_NOT_FOUND = "INTERVIEW_KIT_NOT_FOUND";
    public static final String INTERVIEW_NOT_ON_PANEL = "INTERVIEW_NOT_ON_PANEL";
    public static final String SCORECARD_DUPLICATE = "SCORECARD_DUPLICATE";
    public static final String BOOKING_LINK_NOT_FOUND = "BOOKING_LINK_NOT_FOUND";
    public static final String BOOKING_LINK_CLOSED = "BOOKING_LINK_CLOSED";
    public static final String BOOKING_SLOT_UNAVAILABLE = "BOOKING_SLOT_UNAVAILABLE";
    public static final String GUEST_LINK_NOT_FOUND = "GUEST_LINK_NOT_FOUND";
    public static final String GUEST_LINK_CLOSED = "GUEST_LINK_CLOSED";
    public static final String SHORTLIST_NOT_FOUND = "SHORTLIST_NOT_FOUND";
    public static final String SHORTLIST_CLOSED = "SHORTLIST_CLOSED";
    /** IATS-271: job-service could not say how a client wants names shown; no link is made. */
    public static final String CLIENT_SETTINGS_UNAVAILABLE = "CLIENT_SETTINGS_UNAVAILABLE";
    /** IATS-271: the client is not one of this firm's clients (job-service said 404). */
    public static final String CLIENT_NOT_FOUND = "CLIENT_NOT_FOUND";
    public static final String PLACEMENT_NOT_FOUND = "PLACEMENT_NOT_FOUND";
    public static final String PLACEMENT_DUPLICATE = "PLACEMENT_DUPLICATE";
    public static final String PLACEMENT_NOT_HIRED = "PLACEMENT_NOT_HIRED";
    public static final String NEXT_STEP_FORBIDDEN = "NEXT_STEP_FORBIDDEN";
    public static final String NEXT_STEP_NOT_FOUND = "NEXT_STEP_NOT_FOUND";
    public static final String SUBMITTAL_NOT_FOUND = "SUBMITTAL_NOT_FOUND";
    public static final String SUBMITTAL_DUPLICATE = "SUBMITTAL_DUPLICATE";
    public static final String SUBMITTAL_ALREADY_WITH_CLIENT = "SUBMITTAL_ALREADY_WITH_CLIENT";
    public static final String SUBMITTAL_INVALID_STATE = "SUBMITTAL_INVALID_STATE";
    public static final String VMS_ORDER_NOT_FOUND = "VMS_ORDER_NOT_FOUND";
    public static final String VMS_RATE_ABOVE_CAP = "VMS_RATE_ABOVE_CAP";
    public static final String VMS_SUBMITTAL_LIMIT = "VMS_SUBMITTAL_LIMIT";
    public static final String VMS_ORDER_CLOSED = "VMS_ORDER_CLOSED";
    public static final String M365_NOT_CONFIGURED = "M365_NOT_CONFIGURED";
    public static final String M365_NOT_CONNECTED = "M365_NOT_CONNECTED";
    public static final String M365_STATE_INVALID = "M365_STATE_INVALID";
    public static final String M365_ALREADY_SENT = "M365_ALREADY_SENT";
    public static final String M365_NOT_SENDABLE = "M365_NOT_SENDABLE";
    public static final String M365_FAILED = "M365_FAILED";
    public static final String AI_ARTIFACT_NOT_FOUND = "AI_ARTIFACT_NOT_FOUND";
    public static final String AI_ARTIFACT_INVALID_STATE = "AI_ARTIFACT_INVALID_STATE";
    public static final String AI_ARTIFACT_NOT_REVIEWABLE = "AI_ARTIFACT_NOT_REVIEWABLE";
    /** IATS-273: the worker asked for inputs of an artifact that is no longer waiting for it. */
    public static final String AI_ARTIFACT_NOT_PENDING = "AI_ARTIFACT_NOT_PENDING";

    public static final String BACKGROUND_CHECK_NOT_FOUND = "BACKGROUND_CHECK_NOT_FOUND";
    public static final String BACKGROUND_CHECK_DUPLICATE = "BACKGROUND_CHECK_DUPLICATE";
    public static final String BACKGROUND_CHECK_TOO_EARLY = "BACKGROUND_CHECK_TOO_EARLY";
    public static final String BACKGROUND_CHECK_INVALID_STATE = "BACKGROUND_CHECK_INVALID_STATE";
    public static final String BACKGROUND_CHECK_NOT_CONFIGURED = "BACKGROUND_CHECK_NOT_CONFIGURED";
    public static final String BACKGROUND_CHECK_PROVIDER_ERROR = "BACKGROUND_CHECK_PROVIDER_ERROR";

    // IATS-273: sending from the agency's own reply subdomain, and decisions captured from replies.
    public static final String MAIL_DOMAIN_INVALID = "MAIL_DOMAIN_INVALID";
    public static final String MAIL_DOMAIN_EXISTS = "MAIL_DOMAIN_EXISTS";
    public static final String MAIL_DOMAIN_TAKEN = "MAIL_DOMAIN_TAKEN";
    public static final String MAIL_DOMAIN_NOT_FOUND = "MAIL_DOMAIN_NOT_FOUND";
    public static final String MAIL_DOMAIN_NOT_VERIFIED = "MAIL_DOMAIN_NOT_VERIFIED";
    public static final String MAIL_SENDER_MISSING = "MAIL_SENDER_MISSING";
    public static final String MAIL_SENDER_TAKEN = "MAIL_SENDER_TAKEN";
    public static final String MAIL_NOT_CONFIGURED = "MAIL_NOT_CONFIGURED";
    public static final String MAIL_SEND_FAILED = "MAIL_SEND_FAILED";
    public static final String MAIL_NOT_FOUND = "MAIL_NOT_FOUND";
    public static final String MAIL_ALREADY_RESOLVED = "MAIL_ALREADY_RESOLVED";
    public static final String MAIL_PREVIEW_MISMATCH = "MAIL_PREVIEW_MISMATCH";
    public static final String MAIL_PREVIEW_USED = "MAIL_PREVIEW_USED";
    public static final String MAIL_REVIEW_REQUIRED = "MAIL_REVIEW_REQUIRED";
    public static final String MAIL_RECIPIENTS_SPAN_TENANTS = "MAIL_RECIPIENTS_SPAN_TENANTS";

    private ApplicationErrorCodes() {}
}
