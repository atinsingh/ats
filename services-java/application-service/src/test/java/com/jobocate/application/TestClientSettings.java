package com.jobocate.application;

import com.jobocate.application.application.CandidateNames;
import com.jobocate.application.application.ClientSettings;
import com.jobocate.application.application.FirmNames;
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
 * Stands in for job-service, candidate-service and ats-core-service in tests. Everything is keyed by
 * tenant, as the real services are: a client set up in one firm is not found from another. Clients
 * no test set up show full names; people no test named are "Dana Carter"; firms are "Test Staffing".
 */
@TestConfiguration
public class TestClientSettings {

    private static final Map<String, ClientSettings.NameDisplay> DISPLAY = new ConcurrentHashMap<>();
    private static final Map<UUID, UUID> CLIENT_FIRM = new ConcurrentHashMap<>();
    private static final Map<String, String> NAMES = new ConcurrentHashMap<>();
    private static final Map<UUID, Boolean> UNREACHABLE = new ConcurrentHashMap<>();
    public static final String FIRM = "Test Staffing";

    private static String key(UUID tenant, UUID id) {
        return tenant + ":" + id;
    }

    /** The client belongs to this firm and shows people this way. */
    public static void display(UUID tenant, UUID client, ClientSettings.NameDisplay d) {
        CLIENT_FIRM.put(client, tenant);
        DISPLAY.put(key(tenant, client), d);
    }

    public static void name(UUID tenant, UUID candidate, String fullName) {
        NAMES.put(key(tenant, candidate), fullName);
    }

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
            UUID firm = CLIENT_FIRM.get(client);
            if (firm != null && !firm.equals(tenant)) {
                throw new ApplicationException(ApplicationErrorCodes.CLIENT_NOT_FOUND, HttpStatus.NOT_FOUND,
                        "This client was not found");
            }
            return DISPLAY.getOrDefault(key(tenant, client), ClientSettings.NameDisplay.FULL);
        };
    }

    @Bean
    @Primary
    CandidateNames testCandidateNames() {
        return (tenant, candidate) -> NAMES.getOrDefault(key(tenant, candidate), "Dana Carter");
    }

    @Bean
    @Primary
    FirmNames testFirmNames() {
        return tenant -> FIRM;
    }
}
