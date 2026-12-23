package com.jobocate.application.infrastructure.clients;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.application.FirmNames;
import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/** Asks ats-core-service's internal API with the internal token, for the caller's tenant. Fails closed. */
@Component
public class HttpFirmNames implements FirmNames {

    private static final Logger log = LoggerFactory.getLogger(HttpFirmNames.class);

    private final String base;
    private final String token;
    private final ObjectMapper json;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();

    public HttpFirmNames(
            @Value("${jobocate.ats-core-service.internal-url:}") String baseUrl,
            @Value("${jobocate.internal-token:}") String token,
            ObjectMapper json) {
        this.base = baseUrl == null ? "" : baseUrl.replaceAll("/+$", "");
        this.token = token;
        this.json = json;
        if (base.isBlank()) {
            log.warn("jobocate.ats-core-service.internal-url is not set: shortlist links cannot be made "
                    + "until the firm's name can be read.");
        }
    }

    @Override
    public String displayName(UUID tenantId) {
        if (base.isBlank()) throw unavailable();
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(base + "/internal/v1/tenants/current"))
                    .timeout(Duration.ofSeconds(5))
                    .header("Authorization", "Bearer " + token)
                    .header("X-Jobocate-Tenant-Id", tenantId.toString())
                    .header("Accept", "application/json")
                    .GET()
                    .build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() == 200) {
                String name = json.readTree(res.body()).path("displayName").asText("").trim();
                if (!name.isEmpty()) return name.length() > 120 ? name.substring(0, 120) : name;
            }
            log.warn("ats-core-service answered {} for the firm's name", res.statusCode());
        } catch (Exception e) {
            if (e instanceof InterruptedException) Thread.currentThread().interrupt();
            log.warn("ats-core-service could not be asked for the firm's name: {}", e.getClass().getSimpleName());
        }
        throw unavailable();
    }

    private static ApplicationException unavailable() {
        return new ApplicationException(ApplicationErrorCodes.CLIENT_SETTINGS_UNAVAILABLE, HttpStatus.SERVICE_UNAVAILABLE,
                "We could not read your firm's name for the link, so no link was made. Try again in a minute.");
    }
}
