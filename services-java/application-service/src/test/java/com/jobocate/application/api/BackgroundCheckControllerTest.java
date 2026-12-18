package com.jobocate.application.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.IntegrationTestBase;
import com.jobocate.application.api.ApplicationController.ChangeStatusRequest;
import com.jobocate.application.api.ApplicationController.CreateApplicationRequest;
import com.jobocate.application.infrastructure.persistence.ApplicationStatus;
import com.jobocate.application.infrastructure.persistence.EventOutboxEntity;
import com.jobocate.application.infrastructure.persistence.EventOutboxJpaRepository;
import com.jobocate.platform.security.TenantIdentityFilter;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@AutoConfigureMockMvc
class BackgroundCheckControllerTest extends IntegrationTestBase {

    private static final String TENANT = TenantIdentityFilter.DEV_TENANT_HEADER;
    private static final String USER = "33333333-3333-3333-3333-333333333302";
    private static final String EMAIL = "pat.candidate@example.com";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired EventOutboxJpaRepository outbox;
    @Autowired JdbcTemplate jdbc;

    private MockHttpServletRequestBuilder as(MockHttpServletRequestBuilder req, UUID tenant, String roles) {
        req.header(TENANT, tenant.toString()).header(TenantIdentityFilter.DEV_USER_HEADER, USER);
        if (roles != null) req.header(TenantIdentityFilter.DEV_ROLES_HEADER, roles);
        return req;
    }

    private String apply(UUID tenant) throws Exception {
        String body = mvc.perform(as(post("/api/v1/applications"), tenant, null)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(
                                new CreateApplicationRequest(UUID.randomUUID(), UUID.randomUUID(), null, null))))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return json.readTree(body).get("id").asText();
    }

    private void move(UUID tenant, String app, ApplicationStatus to) throws Exception {
        mvc.perform(as(post("/api/v1/applications/{id}/status", app), tenant, null)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(new ChangeStatusRequest(to, null))))
                .andExpect(status().isOk());
    }

    private String offered(UUID tenant) throws Exception {
        String app = apply(tenant);
        move(tenant, app, ApplicationStatus.SHORTLISTED);
        move(tenant, app, ApplicationStatus.OFFERED);
        return app;
    }

    private ResultActions order(UUID tenant, String app, String email, boolean disclosure) throws Exception {
        return mvc.perform(as(post("/api/v1/background-checks"), tenant, "RECRUITER")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"applicationId\":\"" + app + "\",\"kinds\":[\"IDENTITY\",\"CRIMINAL_CANADA\"],"
                        + "\"candidateEmail\":\"" + email + "\",\"disclosureGiven\":" + disclosure + "}"));
    }

    private JsonNode ordered(UUID tenant, String app) throws Exception {
        return json.readTree(order(tenant, app, EMAIL, true)
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString());
    }

    private String caseIdOf(String orderId) {
        return jdbc.queryForObject(
                "SELECT provider_case_id FROM background_check_orders WHERE id = ?", String.class, UUID.fromString(orderId));
    }

    private void partnerSays(String caseId, String status, String result) throws Exception {
        mvc.perform(post("/internal/background-checks/mock/{caseId}", caseId)
                        .header("Authorization", "Bearer jobocate-internal-dev-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"" + status + "\",\"result\":" + (result == null ? "null" : "\"" + result + "\"") + "}"))
                .andExpect(status().isOk());
    }

    @Test
    void ordersThroughThePartnerOnceAnOfferIsMade() throws Exception {
        UUID tenant = UUID.randomUUID();
        String app = offered(tenant);
        JsonNode check = ordered(tenant, app);

        assertThat(check.get("status").asText()).isEqualTo("INVITED");
        assertThat(check.get("provider").asText()).isEqualTo("mock");
        assertThat(check.get("applicationId").asText()).isEqualTo(app);
        assertThat(check.get("kinds")).extracting(JsonNode::asText).containsExactlyInAnyOrder("IDENTITY", "CRIMINAL_CANADA");
        assertThat(check.get("result").isNull()).isTrue();
        assertThat(check.get("reportUrl").isNull()).isTrue();
        assertThat(check.get("orderedByUserId").asText()).isEqualTo(USER);
        assertThat(check.toString()).doesNotContain(EMAIL);

        mvc.perform(as(get("/api/v1/background-checks/{id}", check.get("id").asText()), tenant, "RECRUITER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.timeline[0].kind").value("ORDER_REQUESTED"))
                .andExpect(jsonPath("$.timeline[1].kind").value("PARTNER_ACCEPTED"))
                .andExpect(jsonPath("$.timeline[1].toStatus").value("INVITED"));

        // The audit log records the order; the candidate's email is nowhere in our tables or events.
        List<EventOutboxEntity> audits = outbox.findAll().stream()
                .filter(e -> tenant.equals(e.getTenantId()) && e.getEventType().startsWith("audit.background_check"))
                .toList();
        assertThat(audits).extracting(EventOutboxEntity::getEventType).containsExactly("audit.background_check.ordered");
        assertThat(audits.get(0).getPayload().get("actor_user_id")).isEqualTo(USER);
        assertThat(audits.get(0).getPayload().toString()).doesNotContain(EMAIL);
        Integer leaks = jdbc.queryForObject(
                "SELECT count(*) FROM background_check_orders o JOIN background_check_events e ON e.order_id = o.id"
                        + " WHERE o.tenant_id = ? AND (o::text LIKE ? OR e::text LIKE ?)",
                Integer.class, tenant, "%" + EMAIL + "%", "%" + EMAIL + "%");
        assertThat(leaks).isZero();
    }

    @Test
    void waitsForAnOffer() throws Exception {
        UUID tenant = UUID.randomUUID();
        String app = apply(tenant);
        move(tenant, app, ApplicationStatus.SHORTLISTED);
        order(tenant, app, EMAIL, true)
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("BACKGROUND_CHECK_TOO_EARLY"));
    }

    private ResultActions orderIdentity(UUID tenant, String app) throws Exception {
        return mvc.perform(as(post("/api/v1/background-checks"), tenant, "RECRUITER")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"applicationId\":\"" + app + "\",\"kinds\":[\"IDENTITY\"],"
                        + "\"candidateEmail\":\"" + EMAIL + "\",\"disclosureGiven\":true}"));
    }

    @Test
    void identityAloneCanRunBeforeTheFinalInterview() throws Exception {
        UUID tenant = UUID.randomUUID();
        String early = apply(tenant);
        move(tenant, early, ApplicationStatus.SHORTLISTED);
        // Not before interviews start.
        orderIdentity(tenant, early)
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("BACKGROUND_CHECK_TOO_EARLY"));

        String app = apply(tenant);
        move(tenant, app, ApplicationStatus.SHORTLISTED);
        move(tenant, app, ApplicationStatus.INTERVIEW_SCHEDULED);
        // Record checks still wait for an offer.
        order(tenant, app, EMAIL, true)
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("BACKGROUND_CHECK_TOO_EARLY"));
        orderIdentity(tenant, app)
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.kinds[0]").value("IDENTITY"))
                .andExpect(jsonPath("$.status").value("INVITED"));

        // Ordering changes nothing about the application.
        mvc.perform(as(get("/api/v1/applications/{id}", app), tenant, null))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("INTERVIEW_SCHEDULED"));
    }

    @Test
    void needsTheDisclosureAndAnEmail() throws Exception {
        UUID tenant = UUID.randomUUID();
        String app = offered(tenant);
        order(tenant, app, EMAIL, false).andExpect(status().isBadRequest());
        order(tenant, app, "not-an-email", true).andExpect(status().isBadRequest());
        mvc.perform(as(post("/api/v1/background-checks"), tenant, "RECRUITER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"applicationId\":\"" + app + "\",\"kinds\":[],\"candidateEmail\":\"" + EMAIL
                                + "\",\"disclosureGiven\":true}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void oneOpenCheckPerApplication() throws Exception {
        UUID tenant = UUID.randomUUID();
        String app = offered(tenant);
        String first = ordered(tenant, app).get("id").asText();
        order(tenant, app, EMAIL, true)
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("BACKGROUND_CHECK_DUPLICATE"));

        // Once the first is cancelled, a new one can be ordered.
        mvc.perform(as(post("/api/v1/background-checks/{id}/cancel", first), tenant, "RECRUITER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("CANCELLED"));
        ordered(tenant, app);
    }

    @Test
    void aPartnerRefusalIsKeptAndShown() throws Exception {
        UUID tenant = UUID.randomUUID();
        String app = offered(tenant);
        order(tenant, app, "pat+refuse@example.com", true)
                .andExpect(status().isBadGateway())
                .andExpect(jsonPath("$.error.code").value("BACKGROUND_CHECK_PROVIDER_ERROR"));

        mvc.perform(as(get("/api/v1/background-checks").param("applicationId", app), tenant, "RECRUITER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].status").value("ORDER_FAILED"))
                .andExpect(jsonPath("$[0].failureCode").value("PROVIDER_REJECTED"));
        // A failed order does not block a corrected one.
        ordered(tenant, app);
    }

    @Test
    void partnerResultsNeverMoveTheApplication() throws Exception {
        UUID tenant = UUID.randomUUID();
        String app = offered(tenant);
        String id = ordered(tenant, app).get("id").asText();
        String caseId = caseIdOf(id);

        partnerSays(caseId, "IN_PROGRESS", null);
        partnerSays(caseId, "COMPLETE", "CRITERIA_NOT_MET");
        // A repeated webhook changes nothing.
        partnerSays(caseId, "COMPLETE", "CRITERIA_NOT_MET");

        mvc.perform(as(get("/api/v1/background-checks/{id}", id), tenant, "RECRUITER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.check.status").value("COMPLETE"))
                .andExpect(jsonPath("$.check.result").value("CRITERIA_NOT_MET"))
                .andExpect(jsonPath("$.check.needsReview").value(true))
                .andExpect(jsonPath("$.check.reportUrl").value("https://partner.example/mock/reports/" + caseId))
                .andExpect(jsonPath("$.timeline.length()").value(5))
                .andExpect(jsonPath("$.timeline[4].kind").value("RESULT_RECEIVED"));

        mvc.perform(as(get("/api/v1/applications/{id}", app), tenant, null))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("OFFERED"));

        List<String> actions = outbox.findAll().stream()
                .filter(e -> tenant.equals(e.getTenantId()) && e.getEventType().startsWith("audit.background_check"))
                .map(EventOutboxEntity::getEventType)
                .toList();
        // findAll() has no order, and events from one transaction share a timestamp, so compare as a set.
        assertThat(actions).containsExactlyInAnyOrder(
                "audit.background_check.ordered",
                "audit.background_check.status_changed",
                "audit.background_check.status_changed",
                "audit.background_check.result_received");

        // A completed order cannot be cancelled.
        mvc.perform(as(post("/api/v1/background-checks/{id}/cancel", id), tenant, "RECRUITER"))
                .andExpect(status().isConflict());
    }

    @Test
    void firmsSeeOnlyTheirOwnChecks() throws Exception {
        UUID tenant = UUID.randomUUID();
        String id = ordered(tenant, offered(tenant)).get("id").asText();
        UUID other = UUID.randomUUID();
        mvc.perform(as(get("/api/v1/background-checks/{id}", id), other, "RECRUITER")).andExpect(status().isNotFound());
        mvc.perform(as(post("/api/v1/background-checks/{id}/cancel", id), other, "RECRUITER")).andExpect(status().isNotFound());
        mvc.perform(as(get("/api/v1/background-checks"), other, "RECRUITER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void onlyRecruitersAndAdminsSeeChecks() throws Exception {
        UUID tenant = UUID.randomUUID();
        for (String role : List.of("HIRING_MANAGER", "INTERVIEWER", "CANDIDATE", "FINANCE_ADMIN")) {
            mvc.perform(as(get("/api/v1/background-checks"), tenant, role)).andExpect(status().isForbidden());
        }
        mvc.perform(as(get("/api/v1/background-checks"), tenant, "COMPLIANCE_ADMIN")).andExpect(status().isOk());
    }

    @Test
    void firmAdminsSetTheWaitingPeriodAndInsyghtSetsThePartnerGroup() throws Exception {
        UUID tenant = UUID.randomUUID();
        mvc.perform(as(get("/api/v1/background-checks/settings"), tenant, "RECRUITER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.provider").value("mock"))
                .andExpect(jsonPath("$.adverseWaitBusinessDays").value(5))
                .andExpect(jsonPath("$.saved").value(false));

        String body = "{\"providerGroupId\":\"grp-123\",\"adverseWaitBusinessDays\":7}";
        mvc.perform(as(put("/api/v1/background-checks/settings"), tenant, "RECRUITER")
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isForbidden());
        // Insyght resells one partner account, so a firm admin cannot point the firm at a group.
        mvc.perform(as(put("/api/v1/background-checks/settings"), tenant, "TENANT_ADMIN")
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isForbidden());
        mvc.perform(as(put("/api/v1/background-checks/settings"), tenant, "TENANT_ADMIN")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"provider\":\"mock\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(as(put("/api/v1/background-checks/settings"), tenant, "SUPER_ADMIN")
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.providerGroupId").value("grp-123"))
                .andExpect(jsonPath("$.adverseWaitBusinessDays").value(7))
                .andExpect(jsonPath("$.saved").value(true));
        mvc.perform(as(put("/api/v1/background-checks/settings"), tenant, "TENANT_ADMIN")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"adverseWaitBusinessDays\":10}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.providerGroupId").value("grp-123"))
                .andExpect(jsonPath("$.adverseWaitBusinessDays").value(10));
        mvc.perform(as(put("/api/v1/background-checks/settings"), tenant, "TENANT_ADMIN")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"adverseWaitBusinessDays\":0}"))
                .andExpect(status().isBadRequest());
        mvc.perform(as(put("/api/v1/background-checks/settings"), tenant, "SUPER_ADMIN")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"provider\":\"nobody\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("BACKGROUND_CHECK_NOT_CONFIGURED"));
    }
}
