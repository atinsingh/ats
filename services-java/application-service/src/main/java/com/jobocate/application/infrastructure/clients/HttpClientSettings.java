package com.jobocate.application.infrastructure.clients;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.application.ClientSettings;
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

/**
 * Asks job-service's internal API with the service's internal token, as candidate-service asks
 * application-service (IATS-232). Fails closed: unset, unreachable or an unexpected answer refuses.
 */
@Component
public class HttpClientSettings implements ClientSettings {

    private static final Logger log = LoggerFactory.getLogger(HttpClientSettings.class);

    private final String base;
    private final String token;
    private final ObjectMapper json;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();

    public HttpClientSettings(
            @Value("${jobocate.job-service.internal-url:}") String baseUrl,
            @Value("${jobocate.internal-token:}") String token,
            ObjectMapper json) {
        this.base = baseUrl == null ? "" : baseUrl.replaceAll("/+$", "");
        this.token = token;
        this.json = json;
        if (base.isBlank()) {
            log.warn("jobocate.job-service.internal-url is not set: shortlist links cannot be made "
                    + "until a client's name settings can be checked.");
        }
    }

    @Override
    public NameDisplay candidateNameDisplay(UUID tenantId, UUID clientId) {
        if (base.isBlank()) throw unavailable();
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(base + "/internal/v1/clients/" + clientId + "/shortlist-settings"))
                    .timeout(Duration.ofSeconds(5))
                    .header("Authorization", "Bearer " + token)
                    .header("X-Jobocate-Tenant-Id", tenantId.toString())
                    .header("Accept", "application/json")
                    .GET()
                    .build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() == 404) {
                throw new ApplicationException(ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.BAD_REQUEST,
                        "This client was not found");
            }
            if (res.statusCode() == 200) {
                return NameDisplay.valueOf(json.readTree(res.body()).path("candidateNameDisplay").asText());
            }
            log.warn("job-service answered {} for a client's shortlist settings", res.statusCode());
        } catch (ApplicationException e) {
            throw e;
        } catch (Exception e) {
            if (e instanceof InterruptedException) Thread.currentThread().interrupt();
            log.warn("job-service could not be asked for a client's shortlist settings: {}", e.getClass().getSimpleName());
        }
        throw unavailable();
    }

    private static ApplicationException unavailable() {
        return new ApplicationException(ApplicationErrorCodes.CLIENT_SETTINGS_UNAVAILABLE, HttpStatus.SERVICE_UNAVAILABLE,
                "We could not check how this client wants names shown, so no link was made. Try again in a minute.");
    }
}
