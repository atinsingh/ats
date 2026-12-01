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
import java.time.Duration;
import java.time.Instant;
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

/** Adverse action steps on a completed check (IATS-232). */
@AutoConfigureMockMvc
class AdverseActionControllerTest extends IntegrationTestBase {

    private static final String USER = "33333333-3333-3333-3333-333333333304";
    private static final String NOTE =
            "Conviction from 2014 for an offence unrelated to warehouse work; reviewed job duties and time passed.";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate jdbc;
    @Autowired EventOutboxJpaRepository outbox;

    private MockHttpServletRequestBuilder as(MockHttpServletRequestBuilder req, UUID tenant) {
        return req.header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                .header(TenantIdentityFilter.DEV_USER_HEADER, USER)
                .header(TenantIdentityFilter.DEV_ROLES_HEADER, "RECRUITER");
    }

    private String offered(UUID tenant) throws Exception {
        String body = mvc.perform(as(post("/api/v1/applications"), tenant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(
                                new CreateApplicationRequest(UUID.randomUUID(), UUID.randomUUID(), null, null))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String app = json.readTree(body).get("id").asText();
        for (ApplicationStatus s : List.of(ApplicationStatus.SHORTLISTED, ApplicationStatus.OFFERED)) {
            mvc.perform(as(post("/api/v1/applications/{id}/status", app), tenant)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsBytes(new ChangeStatusRequest(s, null))))
                    .andExpect(status().isOk());
        }
        return app;
    }

    /** An order the mock partner has completed with the given result. Returns the order id. */
    private String completed(UUID tenant, String app, String result) throws Exception {
        String body = mvc.perform(as(post("/api/v1/background-checks"), tenant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"applicationId\":\"" + app + "\",\"kinds\":[\"CRIMINAL_CANADA\"],"
                                + "\"candidateEmail\":\"lee@example.com\",\"disclosureGiven\":true}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String id = json.readTree(body).get("id").asText();
        partnerSays(id, "COMPLETE", result);
        return id;
    }

    private void partnerSays(String orderId, String status, String result) throws Exception {
        String caseId = jdbc.queryForObject(
                "SELECT provider_case_id FROM background_check_orders WHERE id = ?", String.class, UUID.fromString(orderId));
        mvc.perform(post("/internal/background-checks/mock/{caseId}", caseId)
                        .header("Authorization", "Bearer jobocate-internal-dev-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"" + status + "\",\"result\":" + (result == null ? "null" : "\"" + result + "\"") + "}"))
                .andExpect(status().isOk());
    }

    private ResultActions preNotice(UUID tenant, String id, String note, boolean rights) throws Exception {
        return mvc.perform(as(post("/api/v1/background-checks/{id}/adverse-action/pre-notice", id), tenant)
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(java.util.Map.of(
                        "channel", "EMAIL", "assessmentNote", note, "reportAndRightsIncluded", rights))));
    }

    private ResultActions finalNotice(UUID tenant, String id) throws Exception {
        return mvc.perform(as(post("/api/v1/background-checks/{id}/adverse-action/final", id), tenant)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"channel\":\"EMAIL\"}"));
    }

    private void waitingPeriodOver(String id) {
        jdbc.update("UPDATE background_check_orders SET wait_until = now() - interval '1 minute' WHERE id = ?", UUID.fromString(id));
    }

    @Test
    void aPersonTakesEveryStepInOrder() throws Exception {
        UUID tenant = UUID.randomUUID();
        String app = offered(tenant);
        String id = completed(tenant, app, "CRITERIA_NOT_MET");

        // The notice needs the report copy, the rights summary and a written assessment.
        preNotice(tenant, id, NOTE, false).andExpect(status().isBadRequest());
        preNotice(tenant, id, "too short", true).andExpect(status().isBadRequest());
        // No final notice without a pre-adverse notice.
        finalNotice(tenant, id).andExpect(status().isConflict());

        Instant before = Instant.now();
        JsonNode pre = json.readTree(preNotice(tenant, id, NOTE, true)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.adverse.stage").value("PRE_NOTICE_SENT"))
                .andExpect(jsonPath("$.adverse.noticeChannel").value("EMAIL"))
                .andExpect(jsonPath("$.adverse.decision").isEmpty())
                .andReturn().getResponse().getContentAsString());
        Instant waitUntil = Instant.parse(pre.at("/adverse/waitUntil").asText());
        // Five business days is at least seven calendar days minus a weekend's worth.
        assertThat(Duration.between(before, waitUntil).toDays()).isBetween(5L, 7L);

        // During the waiting period the final notice is refused.
        finalNotice(tenant, id).andExpect(status().isConflict());
        waitingPeriodOver(id);
        finalNotice(tenant, id)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.adverse.stage").value("FINAL_NOTICE_SENT"))
                .andExpect(jsonPath("$.adverse.decision").value("ADVERSE_ACTION"))
                .andExpect(jsonPath("$.adverse.decidedByUserId").value(USER));

        // The application stays where the recruiter put it; moving it is their own step.
        mvc.perform(as(get("/api/v1/applications/{id}", app), tenant)).andExpect(jsonPath("$.status").value("OFFERED"));
        // A final decision is not undone by a later "proceed".
        mvc.perform(as(post("/api/v1/background-checks/{id}/proceed", id), tenant)).andExpect(status().isConflict());

        List<EventOutboxEntity> audits = outbox.findAll().stream()
                .filter(e -> tenant.equals(e.getTenantId()) && e.getEventType().startsWith("audit.background_check.adverse"))
                .toList();
        assertThat(audits).extracting(EventOutboxEntity::getEventType)
                .containsExactly("audit.background_check.adverse_pre_notice", "audit.background_check.adverse_final");
        // The written assessment stays out of the firm-wide audit log.
        assertThat(audits.toString()).doesNotContain("warehouse");
    }

    @Test
    void aDisputeBlocksTheFinalNoticeAndRestartsTheWait() throws Exception {
        UUID tenant = UUID.randomUUID();
        String id = completed(tenant, offered(tenant), "REVIEW");
        preNotice(tenant, id, NOTE, true).andExpect(status().isOk());
        mvc.perform(as(post("/api/v1/background-checks/{id}/adverse-action/dispute", id), tenant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.adverse.stage").value("DISPUTED"));
        waitingPeriodOver(id);
        finalNotice(tenant, id).andExpect(status().isConflict());

        // The partner re-checks; resolving waits for it to finish.
        partnerSays(id, "IN_PROGRESS", "REVIEW");
        mvc.perform(as(post("/api/v1/background-checks/{id}/adverse-action/dispute-resolved", id), tenant))
                .andExpect(status().isConflict());
        partnerSays(id, "COMPLETE", "REVIEW");
        mvc.perform(as(post("/api/v1/background-checks/{id}/adverse-action/dispute-resolved", id), tenant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.adverse.stage").value("PRE_NOTICE_SENT"));
        // A fresh waiting period.
        finalNotice(tenant, id).andExpect(status().isConflict());
    }

    @Test
    void aCorrectedClearResultEndsTheAdverseAction() throws Exception {
        UUID tenant = UUID.randomUUID();
        String id = completed(tenant, offered(tenant), "REVIEW");
        preNotice(tenant, id, NOTE, true).andExpect(status().isOk());
        mvc.perform(as(post("/api/v1/background-checks/{id}/adverse-action/dispute", id), tenant)).andExpect(status().isOk());
        partnerSays(id, "COMPLETE", "CLEAR");
        mvc.perform(as(post("/api/v1/background-checks/{id}/adverse-action/dispute-resolved", id), tenant))
                .andExpect(status().isConflict());
        mvc.perform(as(post("/api/v1/background-checks/{id}/proceed", id), tenant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.adverse.decision").value("PROCEED"))
                .andExpect(jsonPath("$.adverse.stage").value("WITHDRAWN"));
    }

    @Test
    void aClearResultCanOnlyProceed() throws Exception {
        UUID tenant = UUID.randomUUID();
        String id = completed(tenant, offered(tenant), "CLEAR");
        preNotice(tenant, id, NOTE, true).andExpect(status().isConflict());
        mvc.perform(as(post("/api/v1/background-checks/{id}/proceed", id), tenant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.adverse.decision").value("PROCEED"))
                .andExpect(jsonPath("$.adverse.stage").isEmpty());
    }

    @Test
    void nothingBeforeThePartnerFinishes() throws Exception {
        UUID tenant = UUID.randomUUID();
        String app = offered(tenant);
        String body = mvc.perform(as(post("/api/v1/background-checks"), tenant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"applicationId\":\"" + app + "\",\"kinds\":[\"IDENTITY\"],"
                                + "\"candidateEmail\":\"lee@example.com\",\"disclosureGiven\":true}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String id = json.readTree(body).get("id").asText();
        preNotice(tenant, id, NOTE, true).andExpect(status().isConflict());
        mvc.perform(as(post("/api/v1/background-checks/{id}/proceed", id), tenant)).andExpect(status().isConflict());
    }

    @Test
    void theWaitingPeriodComesFromTheFirmsSettings() throws Exception {
        UUID tenant = UUID.randomUUID();
        mvc.perform(put("/api/v1/background-checks/settings")
                        .header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                        .header(TenantIdentityFilter.DEV_USER_HEADER, USER)
                        .header(TenantIdentityFilter.DEV_ROLES_HEADER, "TENANT_ADMIN")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"adverseWaitBusinessDays\":10}"))
                .andExpect(status().isOk());
        String id = completed(tenant, offered(tenant), "CRITERIA_NOT_MET");
        Instant before = Instant.now();
        JsonNode pre = json.readTree(preNotice(tenant, id, NOTE, true)
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        Instant waitUntil = Instant.parse(pre.at("/adverse/waitUntil").asText());
        assertThat(Duration.between(before, waitUntil).toDays()).isBetween(13L, 14L);
    }
}
