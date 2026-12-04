package com.jobocate.application.application.backgroundcheck;

import com.jobocate.application.domain.backgroundcheck.CheckKind;
import com.jobocate.application.domain.backgroundcheck.CheckResult;
import com.jobocate.application.domain.backgroundcheck.CheckStatus;
import java.util.Set;
import java.util.UUID;

/**
 * A background check partner (Certn first, IATS-231). Adapters translate between our order model
 * and the partner's API. They never decide anything about the candidate and never return report
 * contents: only status, the overall result level and a link to read the report at the partner.
 */
public interface BackgroundCheckProvider {

    /** Stable key stored on each order, e.g. "certn" or "mock". */
    String key();

    /** False for test doubles, which a hosted environment refuses to use. */
    boolean isReal();

    /** False until the partner's credentials are set; nothing can be ordered through it before then. */
    default boolean isConfigured() {
        return true;
    }

    /**
     * Orders the checks and asks the partner to invite the candidate, who gives consent and
     * personal details to the partner directly. The request's reference is our order id.
     */
    Ordered order(OrderRequest request);

    /** The partner's current view of a case. */
    Snapshot fetch(String providerCaseId);

    /**
     * Asks the partner to cancel. Must be safe to call on a case that is already closed. A partner
     * with no cancel API throws {@link ProviderException} with code {@link #CANCEL_AT_PARTNER}.
     */
    void cancel(String providerCaseId);

    /**
     * Where a permitted person reads the report at the partner, behind the partner's own sign-in.
     * Null when the partner has no stable link.
     */
    String reportUrl(String providerCaseId);

    record OrderRequest(
            UUID tenantId, String providerGroupId, UUID reference, String candidateEmail, Set<CheckKind> kinds) {}

    record Ordered(String providerCaseId, CheckStatus status) {}

    /** @param result null until every check is closed */
    record Snapshot(CheckStatus status, CheckResult result) {}

    String CANCEL_AT_PARTNER = "CANCEL_AT_PARTNER";

    /** The partner refused the order or could not be reached. The message never contains personal data. */
    class ProviderException extends RuntimeException {
        private final String code;

        public ProviderException(String code, String message) {
            super(message);
            this.code = code;
        }

        public ProviderException(String code, String message, Throwable cause) {
            super(message, cause);
            this.code = code;
        }

        public String code() {
            return code;
        }
    }
}
