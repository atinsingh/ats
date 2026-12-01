package com.jobocate.application.infrastructure.backgroundcheck;

import com.jobocate.application.application.backgroundcheck.BackgroundCheckProvider;
import com.jobocate.application.domain.backgroundcheck.CheckResult;
import com.jobocate.application.domain.backgroundcheck.CheckStatus;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Component;

/**
 * Stand-in partner for local work, demos and tests, so nothing waits on a partner contract. Holds
 * cases in memory. An email whose local part ends in {@code +refuse} makes the order fail, the way
 * a partner refuses a bad request. {@link #simulate} moves a case along; the internal mock endpoint
 * calls it. A hosted environment refuses to order through it (see BackgroundCheckService).
 */
@Component
public class MockBackgroundCheckProvider implements BackgroundCheckProvider {

    public static final String KEY = "mock";

    private final Map<String, Snapshot> cases = new ConcurrentHashMap<>();

    @Override
    public String key() {
        return KEY;
    }

    @Override
    public boolean isReal() {
        return false;
    }

    @Override
    public Ordered order(OrderRequest request) {
        String local = request.candidateEmail().substring(0, request.candidateEmail().indexOf('@'));
        if (local.endsWith("+refuse")) {
            throw new ProviderException("PROVIDER_REJECTED", "The partner refused the order");
        }
        String id = "mock-" + UUID.randomUUID();
        cases.put(id, new Snapshot(CheckStatus.INVITED, null));
        return new Ordered(id, CheckStatus.INVITED);
    }

    @Override
    public Snapshot fetch(String providerCaseId) {
        Snapshot s = cases.get(providerCaseId);
        if (s == null) throw new ProviderException("PROVIDER_CASE_NOT_FOUND", "Unknown case");
        return s;
    }

    @Override
    public void cancel(String providerCaseId) {
        cases.computeIfPresent(
                providerCaseId,
                (k, s) -> s.status() == CheckStatus.COMPLETE ? s : new Snapshot(CheckStatus.CANCELLED, null));
    }

    @Override
    public String reportUrl(String providerCaseId) {
        return "https://partner.example/mock/reports/" + providerCaseId;
    }

    /** Sets what the partner will report next for a case. */
    public void simulate(String providerCaseId, CheckStatus status, CheckResult result) {
        if (!cases.containsKey(providerCaseId)) {
            throw new ProviderException("PROVIDER_CASE_NOT_FOUND", "Unknown case");
        }
        cases.put(providerCaseId, new Snapshot(status, result));
    }
}
