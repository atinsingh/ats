package com.jobocate.application;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.PostgreSQLContainer;

/**
 * Boots a PostgreSQL container once per test class and disables Kafka /
 * outbox publisher / security for isolation. Concrete subclasses run any
 * needed authn/authz tests separately.
 */
@SpringBootTest(
        classes = ApplicationServiceApplication.class,
        properties = {
            "spring.kafka.bootstrap-servers=PLAINTEXT://localhost:1",
            "spring.autoconfigure.exclude=org.springframework.boot.autoconfigure.kafka.KafkaAutoConfiguration",
            "jobocate.outbox.publisher.enabled=false",
            // Tests call the candidate.erased listener directly; don't start a consumer with no broker.
            "jobocate.kafka.candidate-erased-autostart=false",
            "jobocate.candidate-updates.schedule-enabled=false",
            "jobocate.security.allow-dev-tenant-header=true",
            // IATS-273: a test-only key (never used outside tests) and the inbound host the fake DNS answers with.
            "jobocate.mail.key=dGVzdC1vbmx5LW1haWwta2V5LTMyLWJ5dGVzLWxvbmchIQ==",
            "jobocate.mail.inbound-host=mx.insyght-test.net",
            "jobocate.mail.spf=include:_spf.relay-test.net",
            "jobocate.mail.app-url=https://app.insyght-test.net",
            "jobocate.erasure-key=dGVzdC1vbmx5LWVyYXN1cmUta2V5LTMyLWJ5dGVzLWxvbmch"
        })
@Import({TestClientSettings.class, TestMail.class})
public abstract class IntegrationTestBase {

    // One container for the whole test run. Spring caches the context across test classes, so a
    // per-class container would leave later classes pointing at a stopped database.
    static final PostgreSQLContainer<?> POSTGRES =
            new PostgreSQLContainer<>("postgres:16-alpine")
                    .withDatabaseName("jobocate_test")
                    .withUsername("jobocate")
                    .withPassword("jobocate");

    static {
        POSTGRES.start();
    }

    @DynamicPropertySource
    static void dataSource(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
    }
}
