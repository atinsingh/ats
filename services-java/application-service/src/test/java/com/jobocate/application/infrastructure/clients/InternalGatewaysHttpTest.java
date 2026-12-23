package com.jobocate.application.infrastructure.clients;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.application.ClientSettings.NameDisplay;
import com.jobocate.application.domain.ApplicationException;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

/**
 * IATS-271: the three internal reads, against a real HTTP server standing in for job-service,
 * candidate-service and ats-core-service. They send the internal token and the caller's tenant, use
 * what comes back, and refuse on anything else.
 */
class InternalGatewaysHttpTest {

    private static final UUID TENANT = UUID.randomUUID();
    private static final UUID ID = UUID.randomUUID();

    private HttpServer server;
    private String base;
    /** Path to (status, body). */
    private final Map<String, Object[]> answers = new ConcurrentHashMap<>();
    private final Map<String, String> seen = new ConcurrentHashMap<>();

    @BeforeEach
    void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", ex -> {
            String path = ex.getRequestURI().getPath();
            seen.put("auth", String.valueOf(ex.getRequestHeaders().getFirst("Authorization")));
            seen.put("tenant", String.valueOf(ex.getRequestHeaders().getFirst("X-Jobocate-Tenant-Id")));
            Object[] a = answers.getOrDefault(path, new Object[] {404, ""});
            byte[] body = ((String) a[1]).getBytes(StandardCharsets.UTF_8);
            ex.sendResponseHeaders((Integer) a[0], body.length == 0 ? -1 : body.length);
            if (body.length > 0) ex.getResponseBody().write(body);
            ex.close();
        });
        server.start();
        base = "http://127.0.0.1:" + server.getAddress().getPort();
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    private static int status(Throwable e) {
        return ((ApplicationException) e).status().value();
    }

    @Test
    void clientSettingsReadsTheSettingAndRefusesAnythingElse() {
        HttpClientSettings settings = new HttpClientSettings(base, "secret", new ObjectMapper());
        String path = "/internal/v1/clients/" + ID + "/shortlist-settings";
        answers.put(path, new Object[] {200, "{\"candidateNameDisplay\":\"INITIALS\"}"});
        assertThat(settings.candidateNameDisplay(TENANT, ID)).isEqualTo(NameDisplay.INITIALS);
        assertThat(seen).containsEntry("auth", "Bearer secret").containsEntry("tenant", TENANT.toString());

        answers.put(path, new Object[] {404, ""});
        assertThatThrownBy(() -> settings.candidateNameDisplay(TENANT, ID))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND.value()));
        answers.put(path, new Object[] {500, "oops"});
        assertThatThrownBy(() -> settings.candidateNameDisplay(TENANT, ID))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE.value()));
        answers.put(path, new Object[] {200, "{\"candidateNameDisplay\":\"SOMETHING\"}"});
        assertThatThrownBy(() -> settings.candidateNameDisplay(TENANT, ID))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE.value()));
    }

    @Test
    void candidateNamesReadsTheNameOnRecordAndRefusesAnythingElse() {
        HttpCandidateNames names = new HttpCandidateNames(base, "secret", new ObjectMapper());
        String path = "/internal/v1/candidates/" + ID + "/name";
        answers.put(path, new Object[] {200, "{\"fullName\":\"Dana Carter\"}"});
        assertThat(names.fullName(TENANT, ID)).isEqualTo("Dana Carter");
        assertThat(seen).containsEntry("auth", "Bearer secret").containsEntry("tenant", TENANT.toString());

        answers.put(path, new Object[] {404, ""});
        assertThatThrownBy(() -> names.fullName(TENANT, ID)).hasMessageContaining("no name on record");
        answers.put(path, new Object[] {200, "{\"fullName\":\"  \"}"});
        assertThatThrownBy(() -> names.fullName(TENANT, ID))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE.value()));
        answers.put(path, new Object[] {503, ""});
        assertThatThrownBy(() -> names.fullName(TENANT, ID))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE.value()));
        assertThatThrownBy(() -> new HttpCandidateNames("", "x", new ObjectMapper()).fullName(TENANT, ID))
                .isInstanceOf(ApplicationException.class);
    }

    @Test
    void firmNamesReadsTheTenantsOwnNameAndRefusesAnythingElse() {
        HttpFirmNames firms = new HttpFirmNames(base, "secret", new ObjectMapper());
        String path = "/internal/v1/tenants/current";
        answers.put(path, new Object[] {200, "{\"displayName\":\"Harbour Staffing\"}"});
        assertThat(firms.displayName(TENANT)).isEqualTo("Harbour Staffing");
        assertThat(seen).containsEntry("auth", "Bearer secret").containsEntry("tenant", TENANT.toString());
        answers.put(path, new Object[] {404, ""});
        assertThatThrownBy(() -> firms.displayName(TENANT))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE.value()));
        assertThatThrownBy(() -> new HttpFirmNames("", "x", new ObjectMapper()).displayName(TENANT))
                .isInstanceOf(ApplicationException.class);
    }
}
