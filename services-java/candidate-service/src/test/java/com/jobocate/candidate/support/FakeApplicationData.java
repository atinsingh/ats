package com.jobocate.candidate.support;

import com.jobocate.candidate.application.ApplicationDataGateway;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;

/**
 * Stands in for application-service in tests (IATS-232). By default a person has no applications;
 * a test can give someone pipeline activity, or make the service unreachable for them.
 */
@TestConfiguration
public class FakeApplicationData {

    public static final Map<UUID, Pipeline> ACTIVITY = new ConcurrentHashMap<>();
    public static final Map<UUID, Boolean> UNREACHABLE = new ConcurrentHashMap<>();

    public record Pipeline(int open, java.time.Instant last) {}

    @Bean
    @Primary
    ApplicationDataGateway fakeApplicationDataGateway() {
        return new ApplicationDataGateway() {
            @Override
            public Optional<String> personalData(UUID tenantId, UUID candidateId) {
                if (UNREACHABLE.containsKey(candidateId)) return Optional.empty();
                return Optional.of("{\"applications\":[],\"scorecards\":[],\"offers\":[]}");
            }

            @Override
            public Optional<ApplicationDataGateway.Activity> activity(UUID tenantId, UUID candidateId) {
                if (UNREACHABLE.containsKey(candidateId)) return Optional.empty();
                Pipeline a = ACTIVITY.get(candidateId);
                return Optional.of(a == null
                        ? new ApplicationDataGateway.Activity(0, null)
                        : new ApplicationDataGateway.Activity(a.open(), a.last()));
            }
        };
    }
}
