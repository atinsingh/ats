package com.jobocate.application.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.IntegrationTestBase;
import com.jobocate.application.api.ApplicationController.ChangeStatusRequest;
import com.jobocate.application.api.ApplicationController.CreateApplicationRequest;
import com.jobocate.application.infrastructure.persistence.ApplicationStatus;
import com.jobocate.platform.security.TenantIdentityFilter;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * Certn end to end against a fake CertnCentric API (IATS-231): the order request Certn receives,
 * signed webhooks, re-reading the case, repeats and refusals.
 */
@AutoConfigureMockMvc
class CertnWebhookControllerTest extends IntegrationTestBase {

    private static final String KEY = "sk_test_fake";
    private static final String SECRET = "whsec-test-signing-key";
    private static final String EMAIL = "sam.candidate@example.com";
    private static final String USER = "33333333-3333-3333-3333-333333333303";

    /** Fake Certn: records requests, serves whatever case state the test sets. */
    static final HttpServer CERTN;
    static final List<String[]> REQUESTS = new CopyOnWriteArrayList<>(); // method, path, auth, body
    static final Map<String, String> CASES = new ConcurrentHashMap<>(); // id -> GET body
    static volatile int orderStatus = 201;

    static {
        try {
            CERTN = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
        CERTN.createContext("/api/public/cases/", ex -> {
            String body = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            String path = ex.getRequestURI().getPath();
            REQUESTS.add(new String[] {ex.getRequestMethod(), path, ex.getRequestHeaders().getFirst("Authorization"), body});
            String out;
            int code;
            if (path.equals("/api/public/cases/order/")) {
                code = orderStatus;
                if (code == 201) {
                    String id = UUID.randomUUID().toString();
                    CASES.put(id, "{\"id\":\"" + id + "\",\"overall_status\":\"APPLICANT_INVITED\",\"overall_score\":null}");
                    out = "{\"id\":\"" + id + "\",\"invite_link\":null}";
                } else {
                    out = "{\"type\":\"validation_error\",\"errors\":[{\"code\":\"invalid\",\"attr\":\"email_address\",\"detail\":\"" + EMAIL + " is bad\"}]}";
                }
            } else {
                String id = path.substring("/api/public/cases/".length()).replace("/", "");
                out = CASES.get(id);
                code = out == null ? 404 : 200;
                if (out == null) out = "{}";
            }
            byte[] bytes = out.getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(code, bytes.length);
            ex.getResponseBody().write(bytes);
            ex.close();
        });
        CERTN.start();
    }

    @AfterAll
    static void stop() {
        CERTN.stop(0);
    }

    @DynamicPropertySource
    static void certn(DynamicPropertyRegistry registry) {
        registry.add("jobocate.background-checks.certn.base-url", () -> "http://127.0.0.1:" + CERTN.getAddress().getPort());
        registry.add("jobocate.background-checks.certn.api-key", () -> KEY);
        registry.add("jobocate.background-checks.certn.webhook-secret", () -> SECRET);
        registry.add("jobocate.background-checks.certn.case-url-template", () -> "https://portal.example/cases/{caseId}");
    }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;

    private MockHttpServletRequestBuilder as(MockHttpServletRequestBuilder req, UUID tenant, String roles) {
        return req.header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                .header(TenantIdentityFilter.DEV_USER_HEADER, USER)
                .header(TenantIdentityFilter.DEV_ROLES_HEADER, roles);
    }

    private String offered(UUID tenant) throws Exception {
        String body = mvc.perform(as(post("/api/v1/applications"), tenant, "RECRUITER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(
                                new CreateApplicationRequest(UUID.randomUUID(), UUID.randomUUID(), null, null))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String app = json.readTree(body).get("id").asText();
        for (ApplicationStatus s : List.of(ApplicationStatus.SHORTLISTED, ApplicationStatus.OFFERED)) {
            mvc.perform(as(post("/api/v1/applications/{id}/status", app), tenant, "RECRUITER")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsBytes(new ChangeStatusRequest(s, null))))
                    .andExpect(status().isOk());
        }
        return app;
    }

    private UUID certnFirm() throws Exception {
        UUID tenant = UUID.randomUUID();
        // Only Insyght staff choose the partner and the firm's group (decided 2026-12-01).
        mvc.perform(as(put("/api/v1/background-checks/settings"), tenant, "SUPER_ADMIN")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"provider\":\"certn\",\"providerGroupId\":\"2a1ac795-d744-4604-942b-620b91ce44b9\"}"))
                .andExpect(status().isOk());
        return tenant;
    }

    private ResultActions order(UUID tenant, String app) throws Exception {
        return mvc.perform(as(post("/api/v1/background-checks"), tenant, "RECRUITER")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"applicationId\":\"" + app + "\",\"kinds\":[\"CRIMINAL_CANADA\",\"IDENTITY\"],"
                        + "\"candidateEmail\":\"" + EMAIL + "\",\"disclosureGiven\":true}"));
    }

    private static String sign(String body, String secret) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        return HexFormat.of().formatHex(mac.doFinal(body.getBytes(StandardCharsets.UTF_8)));
    }

    private ResultActions deliver(String body, String signature) throws Exception {
        MockHttpServletRequestBuilder req = post("/webhooks/background-checks/certn")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body);
        if (signature != null) req.header("X-Signature", signature);
        return mvc.perform(req);
    }

    private static String event(String eventId, String caseId, String status) {
        return "{\"created\":\"2026-12-01T12:00:00Z\",\"event_id\":\"" + eventId + "\",\"event_type\":\"CASE_STATUS_CHANGED\","
                + "\"object_id\":\"" + caseId + "\",\"object_type\":\"CASE\",\"case_status\":\"" + status + "\"}";
    }

    @Test
    void ordersThroughCertnAndFollowsSignedWebhooks() throws Exception {
        UUID tenant = certnFirm();
        String app = offered(tenant);
        int before = REQUESTS.size();
        JsonNode check = json.readTree(order(tenant, app)
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString());
        assertThat(check.get("provider").asText()).isEqualTo("certn");
        assertThat(check.get("status").asText()).isEqualTo("INVITED");

        // What Certn received: an invite order with our check codes, the firm's group and the API key.
        String[] sent = REQUESTS.get(before);
        assertThat(sent[0]).isEqualTo("POST");
        assertThat(sent[1]).isEqualTo("/api/public/cases/order/");
        assertThat(sent[2]).isEqualTo("Api-Key " + KEY);
        JsonNode body = json.readTree(sent[3]);
        assertThat(body.get("email_address").asText()).isEqualTo(EMAIL);
        assertThat(body.get("send_invite_email").asBoolean()).isTrue();
        assertThat(body.get("group").asText()).isEqualTo("2a1ac795-d744-4604-942b-620b91ce44b9");
        assertThat(body.get("check_types_with_arguments").fieldNames()).toIterable()
                .containsExactlyInAnyOrder("BASIC_CANADIAN_CRIMINAL_RECORD_REPORT_2", "IDENTITY_VERIFICATION_1");
        assertThat(body.has("input_claims")).as("never Quickscreen").isFalse();

        String caseId = jdbc.queryForObject(
                "SELECT provider_case_id FROM background_check_orders WHERE id = ?",
                String.class, UUID.fromString(check.get("id").asText()));
        assertThat(CASES).containsKey(caseId);
        // Certn finishes the case with a REJECT score.
        CASES.put(caseId, "{\"id\":\"" + caseId + "\",\"overall_status\":\"COMPLETE\",\"overall_score\":\"REJECT\"}");
        String ev = event(UUID.randomUUID().toString(), caseId, "COMPLETE");
        deliver(ev, sign(ev, SECRET)).andExpect(status().isOk());

        mvc.perform(as(get("/api/v1/background-checks/{id}", check.get("id").asText()), tenant, "RECRUITER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.check.status").value("COMPLETE"))
                .andExpect(jsonPath("$.check.result").value("CRITERIA_NOT_MET"))
                .andExpect(jsonPath("$.check.reportUrl").value("https://portal.example/cases/" + caseId));
        // The application is where the recruiter left it.
        mvc.perform(as(get("/api/v1/applications/{id}", app), tenant, "RECRUITER"))
                .andExpect(jsonPath("$.status").value("OFFERED"));

        // The same delivery again is acknowledged and not re-read.
        int reads = REQUESTS.size();
        deliver(ev, sign(ev, SECRET)).andExpect(status().isOk());
        assertThat(REQUESTS.size()).isEqualTo(reads);

        // Certn has no cancel API.
        mvc.perform(as(post("/api/v1/background-checks/{id}/cancel", check.get("id").asText()), tenant, "RECRUITER"))
                .andExpect(status().isConflict());
    }

    @Test
    void refusesUnsignedAndWronglySignedDeliveries() throws Exception {
        String ev = event(UUID.randomUUID().toString(), UUID.randomUUID().toString(), "COMPLETE");
        deliver(ev, null).andExpect(status().isUnauthorized());
        deliver(ev, sign(ev, "someone-elses-key")).andExpect(status().isUnauthorized());
        deliver(ev, sign(ev + " ", SECRET)).andExpect(status().isUnauthorized());
        // A correctly signed event about a case we never ordered is acknowledged and ignored.
        deliver(ev, sign(ev, SECRET)).andExpect(status().isOk());
    }

    @Test
    void answersCertnsEndpointCheck() throws Exception {
        mvc.perform(get("/webhooks/background-checks/certn").param("challenge", "abc123_XYZ-9"))
                .andExpect(status().isOk())
                .andExpect(content().string("abc123_XYZ-9"))
                .andExpect(header().string("X-Content-Type-Options", "nosniff"));
        mvc.perform(get("/webhooks/background-checks/certn").param("challenge", "<script>"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void aCertnRefusalNeverLeaksTheCandidateEmail() throws Exception {
        UUID tenant = certnFirm();
        String app = offered(tenant);
        orderStatus = 400;
        try {
            String err = order(tenant, app)
                    .andExpect(status().isBadGateway())
                    .andExpect(jsonPath("$.error.code").value("BACKGROUND_CHECK_PROVIDER_ERROR"))
                    .andReturn().getResponse().getContentAsString();
            assertThat(err).contains("PROVIDER_REJECTED").doesNotContain(EMAIL);
        } finally {
            orderStatus = 201;
        }
        mvc.perform(as(get("/api/v1/background-checks").param("applicationId", app), tenant, "RECRUITER"))
                .andExpect(jsonPath("$[0].status").value("ORDER_FAILED"));
    }
}
