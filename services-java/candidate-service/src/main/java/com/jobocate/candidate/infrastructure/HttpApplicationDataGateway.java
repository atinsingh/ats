package com.jobocate.candidate.infrastructure;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.candidate.application.ApplicationDataGateway;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Asks application-service over its internal API with the service's internal token (IATS-232). */
@Configuration
public class HttpApplicationDataGateway {

    private static final Logger log = LoggerFactory.getLogger(HttpApplicationDataGateway.class);

    @Bean
    ApplicationDataGateway applicationDataGateway(
            @Value("${jobocate.application-service.internal-url:}") String baseUrl,
            @Value("${jobocate.security.internal-token:}") String token,
            ObjectMapper json) {
        if (baseUrl == null || baseUrl.isBlank()) {
            log.warn("jobocate.application-service.internal-url is not set: access exports stay open and "
                    + "retention purge is refused until application data can be checked.");
            return new ApplicationDataGateway() {
                @Override
                public Optional<String> personalData(UUID tenantId, UUID candidateId) {
                    return Optional.empty();
                }

                @Override
                public Optional<Activity> activity(UUID tenantId, UUID candidateId) {
                    return Optional.empty();
                }
            };
        }
        HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
        String base = baseUrl.replaceAll("/+$", "");
        return new ApplicationDataGateway() {
            private Optional<String> get(UUID tenantId, UUID candidateId, String what) {
                try {
                    HttpRequest req = HttpRequest.newBuilder(URI.create(base + "/internal/v1/candidates/" + candidateId + "/" + what))
                            .timeout(Duration.ofSeconds(10))
                            .header("Authorization", "Bearer " + token)
                            .header("X-Jobocate-Tenant-Id", tenantId.toString())
                            .header("Accept", "application/json")
                            .GET()
                            .build();
                    HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
                    if (res.statusCode() == 200) return Optional.of(res.body());
                    log.warn("application-service answered {} for {}", res.statusCode(), what);
                } catch (Exception e) {
                    if (e instanceof InterruptedException) Thread.currentThread().interrupt();
                    log.warn("application-service could not be asked for {}: {}", what, e.getClass().getSimpleName());
                }
                return Optional.empty();
            }

            @Override
            public Optional<String> personalData(UUID tenantId, UUID candidateId) {
                return get(tenantId, candidateId, "personal-data");
            }

            @Override
            public Optional<Activity> activity(UUID tenantId, UUID candidateId) {
                return get(tenantId, candidateId, "activity").flatMap(body -> {
                    try {
                        JsonNode n = json.readTree(body);
                        JsonNode last = n.get("lastActivityAt");
                        return Optional.of(new Activity(
                                n.path("openApplications").asInt(0),
                                last == null || last.isNull() ? null : Instant.parse(last.asText())));
                    } catch (Exception e) {
                        return Optional.empty();
                    }
                });
            }
        };
    }
}
