package com.jobocate.application.infrastructure.clients;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.application.CandidateNames;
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

/** Asks candidate-service's internal API with the internal token. Fails closed; never logs the name. */
@Component
public class HttpCandidateNames implements CandidateNames {

    private static final Logger log = LoggerFactory.getLogger(HttpCandidateNames.class);

    private final String base;
    private final String token;
    private final ObjectMapper json;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();

    public HttpCandidateNames(
            @Value("${jobocate.candidate-service.internal-url:}") String baseUrl,
            @Value("${jobocate.internal-token:}") String token,
            ObjectMapper json) {
        this.base = baseUrl == null ? "" : baseUrl.replaceAll("/+$", "");
        this.token = token;
        this.json = json;
        if (base.isBlank()) {
            log.warn("jobocate.candidate-service.internal-url is not set: initials-only shortlist links "
                    + "cannot be made until names on record can be read.");
        }
    }

    @Override
    public String fullName(UUID tenantId, UUID candidateId) {
        if (base.isBlank()) throw unavailable();
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(base + "/internal/v1/candidates/" + candidateId + "/name"))
                    .timeout(Duration.ofSeconds(5))
                    .header("Authorization", "Bearer " + token)
                    .header("X-Jobocate-Tenant-Id", tenantId.toString())
                    .header("Accept", "application/json")
                    .GET()
                    .build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() == 404) {
                throw new ApplicationException(ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.BAD_REQUEST,
                        "A person on this shortlist has no name on record, so it cannot be shared by initials only");
            }
            if (res.statusCode() == 200) {
                String name = json.readTree(res.body()).path("fullName").asText("");
                if (!name.isBlank()) return name;
            }
            log.warn("candidate-service answered {} for a name on record", res.statusCode());
        } catch (ApplicationException e) {
            throw e;
        } catch (Exception e) {
            if (e instanceof InterruptedException) Thread.currentThread().interrupt();
            log.warn("candidate-service could not be asked for a name on record: {}", e.getClass().getSimpleName());
        }
        throw unavailable();
    }

    private static ApplicationException unavailable() {
        return new ApplicationException(ApplicationErrorCodes.CLIENT_SETTINGS_UNAVAILABLE, HttpStatus.SERVICE_UNAVAILABLE,
                "We could not read the names on record to show initials only, so no link was made. Try again in a minute.");
    }
}
