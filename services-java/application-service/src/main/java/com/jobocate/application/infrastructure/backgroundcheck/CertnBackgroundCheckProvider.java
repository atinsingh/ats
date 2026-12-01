package com.jobocate.application.infrastructure.backgroundcheck;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.application.backgroundcheck.BackgroundCheckProvider;
import com.jobocate.application.domain.backgroundcheck.CheckKind;
import com.jobocate.application.domain.backgroundcheck.CheckResult;
import com.jobocate.application.domain.backgroundcheck.CheckStatus;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Certn, through the CertnCentric public API (IATS-231). Certn's legacy API stopped working on
 * 2026-08-05, so this uses only {@code /api/public/...}:
 *
 * <ul>
 *   <li>Order: {@code POST /api/public/cases/order/} with {@code send_invite_email=true}. Certn emails
 *       the candidate, who gives consent and personal details on Certn's own pages. We never use
 *       Quickscreen, which would have us collect date of birth and addresses.
 *   <li>Status: {@code GET /api/public/cases/{id}/}; {@code overall_status} and {@code overall_score}.
 *   <li>Auth: {@code Authorization: Api-Key ...}. Keys expire after a year; rotate without downtime.
 * </ul>
 *
 * Certn has no public cancel endpoint, so cancelling happens in Certn's portal. Check-type codes
 * differ by account and region; the defaults below must be confirmed against the firm's Certn group
 * in the sandbox before the first live order, and can be overridden in configuration.
 */
@Component
public class CertnBackgroundCheckProvider implements BackgroundCheckProvider {

    public static final String KEY = "certn";

    private static final Logger log = LoggerFactory.getLogger(CertnBackgroundCheckProvider.class);
    private static final Pattern CASE_ID = Pattern.compile("^[A-Za-z0-9-]{1,128}$");

    private final HttpClient http;
    private final ObjectMapper json;
    private final String baseUrl;
    private final String apiKey;
    private final String caseUrlTemplate;
    private final Map<CheckKind, String> checkTypes = new EnumMap<>(CheckKind.class);

    public CertnBackgroundCheckProvider(
            ObjectMapper json,
            @Value("${jobocate.background-checks.certn.base-url:https://api.sandbox.certn.co}") String baseUrl,
            @Value("${jobocate.background-checks.certn.api-key:}") String apiKey,
            @Value("${jobocate.background-checks.certn.case-url-template:}") String caseUrlTemplate,
            @Value("${jobocate.background-checks.certn.check-types.IDENTITY:IDENTITY_VERIFICATION_1}") String identity,
            @Value("${jobocate.background-checks.certn.check-types.CRIMINAL_CANADA:BASIC_CANADIAN_CRIMINAL_RECORD_REPORT_2}") String criminalCanada,
            @Value("${jobocate.background-checks.certn.check-types.CRIMINAL_US:US_CRIMINAL_RECORD_CHECK_TIER_1}") String criminalUs,
            @Value("${jobocate.background-checks.certn.check-types.EMPLOYMENT:EMPLOYMENT_VERIFICATIONS_1}") String employment,
            @Value("${jobocate.background-checks.certn.check-types.EDUCATION:EDUCATION_VERIFICATIONS_1}") String education,
            @Value("${jobocate.background-checks.certn.check-types.REFERENCES:DIGITAL_REFERENCE_CHECKS_1}") String references,
            @Value("${jobocate.background-checks.certn.check-types.DRIVING_RECORD:CA_DRIVER_ABSTRACT_1}") String driving) {
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
        this.json = json;
        this.baseUrl = baseUrl.endsWith("/") ? baseUrl.substring(0, baseUrl.length() - 1) : baseUrl;
        this.apiKey = apiKey == null ? "" : apiKey.strip();
        this.caseUrlTemplate = caseUrlTemplate == null ? "" : caseUrlTemplate.strip();
        checkTypes.put(CheckKind.IDENTITY, identity);
        checkTypes.put(CheckKind.CRIMINAL_CANADA, criminalCanada);
        checkTypes.put(CheckKind.CRIMINAL_US, criminalUs);
        checkTypes.put(CheckKind.EMPLOYMENT, employment);
        checkTypes.put(CheckKind.EDUCATION, education);
        checkTypes.put(CheckKind.REFERENCES, references);
        checkTypes.put(CheckKind.DRIVING_RECORD, driving);
    }

    @Override
    public String key() {
        return KEY;
    }

    @Override
    public boolean isReal() {
        return true;
    }

    @Override
    public boolean isConfigured() {
        return !apiKey.isEmpty();
    }

    @Override
    public Ordered order(OrderRequest request) {
        requireConfigured();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("email_address", request.candidateEmail());
        if (request.providerGroupId() != null && !request.providerGroupId().isBlank()) {
            body.put("group", request.providerGroupId());
        }
        body.put("send_invite_email", true);
        Map<String, Object> checks = new LinkedHashMap<>();
        for (CheckKind kind : request.kinds()) checks.put(checkTypes.get(kind), Map.of());
        body.put("check_types_with_arguments", checks);

        JsonNode res = send(HttpRequest.newBuilder(URI.create(baseUrl + "/api/public/cases/order/"))
                .POST(HttpRequest.BodyPublishers.ofString(write(body), StandardCharsets.UTF_8))
                .header("Content-Type", "application/json"));
        String id = res.path("id").asText("");
        if (!CASE_ID.matcher(id).matches()) {
            throw new ProviderException("PROVIDER_BAD_RESPONSE", "Certn returned no case id");
        }
        // With send_invite_email the case starts at the applicant; later states arrive by webhook.
        return new Ordered(id, CheckStatus.INVITED);
    }

    @Override
    public Snapshot fetch(String providerCaseId) {
        requireConfigured();
        requireCaseId(providerCaseId);
        JsonNode res = send(HttpRequest.newBuilder(URI.create(baseUrl + "/api/public/cases/" + providerCaseId + "/")).GET());
        CheckStatus status = mapStatus(res.path("overall_status").asText(null));
        CheckResult result = mapScore(res.path("overall_score").isNull() ? null : res.path("overall_score").asText(null));
        return new Snapshot(status, result);
    }

    @Override
    public void cancel(String providerCaseId) {
        throw new ProviderException(CANCEL_AT_PARTNER, "Certn has no cancel API; cancel in Certn's portal");
    }

    @Override
    public String reportUrl(String providerCaseId) {
        if (caseUrlTemplate.isEmpty() || providerCaseId == null || !CASE_ID.matcher(providerCaseId).matches()) {
            return null;
        }
        return caseUrlTemplate.replace("{caseId}", providerCaseId);
    }

    /** Certn case status to ours. Unknown values count as in progress, and are logged. */
    static CheckStatus mapStatus(String certn) {
        if (certn == null) return CheckStatus.IN_PROGRESS;
        return switch (certn) {
            case "DRAFT", "CASE_ORDERED", "APPLICANT_INVITED", "APPLICANT_OPENED", "APPLICANT_STARTED" -> CheckStatus.INVITED;
            case "APPLICANT_SUBMITTED", "IN_PROGRESS", "IN_DISPUTE", "PENDING_FULFILLMENT" -> CheckStatus.IN_PROGRESS;
            case "APPLICANT_ACTION_REQUIRED", "CLIENT_ACTION_REQUIRED", "INVITE_UNDELIVERABLE" -> CheckStatus.ACTION_REQUIRED;
            case "APPLICANT_EXPIRED" -> CheckStatus.EXPIRED;
            case "CANCELLED" -> CheckStatus.CANCELLED;
            case "COMPLETE" -> CheckStatus.COMPLETE;
            default -> {
                log.warn("unknown Certn case status {}", certn.length() > 40 ? certn.substring(0, 40) : certn);
                yield CheckStatus.IN_PROGRESS;
            }
        };
    }

    /** Certn's overall score to our result level. REJECT means "did not meet the firm's criteria", never a decision. */
    static CheckResult mapScore(String certn) {
        if (certn == null) return null;
        return switch (certn) {
            case "CLEAR" -> CheckResult.CLEAR;
            case "REVIEW" -> CheckResult.REVIEW;
            case "REJECT" -> CheckResult.CRITERIA_NOT_MET;
            case "RESTRICTED" -> CheckResult.RESTRICTED;
            case "NOT_APPLICABLE" -> CheckResult.NOT_APPLICABLE;
            // Unknown scores still need a person to look.
            default -> CheckResult.REVIEW;
        };
    }

    private JsonNode send(HttpRequest.Builder req) {
        HttpResponse<String> res;
        try {
            res = http.send(
                    req.header("Authorization", "Api-Key " + apiKey)
                            .header("Accept", "application/json")
                            .timeout(Duration.ofSeconds(8))
                            .build(),
                    HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ProviderException("PROVIDER_UNREACHABLE", "Certn call interrupted", e);
        } catch (java.io.IOException e) {
            throw new ProviderException("PROVIDER_UNREACHABLE", "Certn could not be reached", e);
        }
        int code = res.statusCode();
        if (code >= 200 && code < 300) {
            try {
                return json.readTree(res.body() == null || res.body().isBlank() ? "{}" : res.body());
            } catch (java.io.IOException e) {
                throw new ProviderException("PROVIDER_BAD_RESPONSE", "Certn returned unreadable JSON", e);
            }
        }
        // Certn's error bodies can echo what we sent (the candidate's email), so only codes are kept.
        String detail = errorCode(res.body());
        log.warn("Certn call failed status={} error={}", code, detail);
        String ours = switch (code) {
            case 400, 422 -> "PROVIDER_REJECTED";
            case 401, 403 -> "PROVIDER_AUTH_FAILED";
            case 404 -> "PROVIDER_CASE_NOT_FOUND";
            case 429 -> "PROVIDER_RATE_LIMITED";
            default -> "PROVIDER_UNAVAILABLE";
        };
        throw new ProviderException(ours, "Certn answered " + code + (detail == null ? "" : " (" + detail + ")"));
    }

    /** The first {@code errors[].code} and {@code attr}, e.g. "required:email_address". */
    private String errorCode(String body) {
        try {
            JsonNode first = json.readTree(body == null ? "{}" : body).path("errors").path(0);
            if (first.isMissingNode()) return null;
            String c = first.path("code").asText("");
            String attr = first.path("attr").asText("");
            String out = (attr.isEmpty() ? c : c + ":" + attr).replaceAll("[^A-Za-z0-9_:.-]", "");
            return out.isEmpty() ? null : out.substring(0, Math.min(out.length(), 64));
        } catch (Exception e) {
            return null;
        }
    }

    private String write(Object body) {
        try {
            return json.writeValueAsString(body);
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private void requireConfigured() {
        if (!isConfigured()) throw new ProviderException("PROVIDER_NOT_CONFIGURED", "Certn API key is not set");
    }

    private static void requireCaseId(String id) {
        if (id == null || !CASE_ID.matcher(id).matches()) {
            throw new ProviderException("PROVIDER_CASE_NOT_FOUND", "Not a Certn case id");
        }
    }
}
