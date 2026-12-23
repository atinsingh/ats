package com.jobocate.application;

import com.jobocate.application.application.CandidateNames;
import com.jobocate.application.application.ClientSettings;
import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpStatus;

/**
 * Stands in for job-service and candidate-service in tests. Every client shows full names unless a test says otherwise;
 * a client marked {@link #unreachable} fails as job-service being down would.
 */
@TestConfiguration
public class TestClientSettings {

    public static final Map<UUID, ClientSettings.NameDisplay> DISPLAY = new ConcurrentHashMap<>();
    public static final Map<UUID, Boolean> UNREACHABLE = new ConcurrentHashMap<>();

    /** Names on record by candidate id; anyone else is "Dana Carter". */
    public static final Map<UUID, String> NAMES = new ConcurrentHashMap<>();

    public static void unreachable(UUID clientId) {
        UNREACHABLE.put(clientId, true);
    }

    @Bean
    @Primary
    ClientSettings testClientSettings() {
        return (tenant, client) -> {
            if (UNREACHABLE.containsKey(client)) {
                throw new ApplicationException(ApplicationErrorCodes.CLIENT_SETTINGS_UNAVAILABLE,
                        HttpStatus.SERVICE_UNAVAILABLE, "job-service is down in this test");
            }
            return DISPLAY.getOrDefault(client, ClientSettings.NameDisplay.FULL);
        };
    }

    @Bean
    @Primary
    CandidateNames testCandidateNames() {
        return (tenant, candidate) -> NAMES.getOrDefault(candidate, "Dana Carter");
    }
}
