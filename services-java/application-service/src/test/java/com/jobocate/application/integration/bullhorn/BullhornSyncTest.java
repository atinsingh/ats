package com.jobocate.application.integration.bullhorn;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.IntegrationTestBase;
import com.jobocate.application.api.ApplicationController.CreateApplicationRequest;
import com.jobocate.platform.security.TenantIdentityFilter;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** IATS-244: two-way submittal sync against a stand-in that behaves like Bullhorn's REST API. */
@AutoConfigureMockMvc
class BullhornSyncTest extends IntegrationTestBase {

    static final UUID FIRM = UUID.fromString("44444444-4444-4444-4444-444444444401");
    static final String USER = "33333333-3333-3333-3333-333333333301";
    static final BullhornStandIn BULLHORN;

    static {
        try {
            BULLHORN = new BullhornStandIn();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    @DynamicPropertySource
    static void bullhorn(DynamicPropertyRegistry r) {
        r.add("jobocate.bullhorn.enabled", () -> "true");
        r.add("jobocate.bullhorn.tenant-id", FIRM::toString);
        r.add("jobocate.bullhorn.login-info-url", BULLHORN::loginInfoUrl);
        r.add("jobocate.bullhorn.client-id", () -> BullhornStandIn.CLIENT_ID);
        r.add("jobocate.bullhorn.client-secret", () -> BullhornStandIn.CLIENT_SECRET);
        r.add("jobocate.bullhorn.username", () -> BullhornStandIn.USER);
        r.add("jobocate.bullhorn.password", () -> BullhornStandIn.PASSWORD);
        // The test drives each pass itself.
        r.add("jobocate.bullhorn.poll-delay-ms", () -> "3600000");
    }

    @AfterAll
    static void stop() {
        BULLHORN.close();
    }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired BullhornSyncService sync;

    private MockHttpServletRequestBuilder as(MockHttpServletRequestBuilder req, UUID tenant) {
        return req.header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString()).header("X-Jobocate-User-Id", USER);
    }

    private String submittal(UUID tenant, UUID job, UUID candidate) throws Exception {
        String app = json.readTree(mvc.perform(as(post("/api/v1/applications"), tenant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(new CreateApplicationRequest(job, candidate, null, null))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).get("id").asText();
        return json.readTree(mvc.perform(as(post("/api/v1/submittals"), tenant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"applicationId\":\"" + app + "\",\"clientId\":\"" + UUID.randomUUID() + "\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).get("id").asText();
    }

    private void link(String entity, UUID local, long remote) throws Exception {
        mvc.perform(as(post("/api/v1/integrations/bullhorn/links"), FIRM)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("entity", entity, "localId", local, "bullhornId", remote))))
                .andExpect(status().isOk());
    }

    private String insyghtStatus(String submittal) throws Exception {
        return json.readTree(mvc.perform(as(get("/api/v1/submittals/{id}", submittal), FIRM))
                .andReturn().getResponse().getContentAsString()).get("status").asText();
    }

    @Test
    void submittalsFlowBothWaysWithoutEchoes() throws Exception {
        UUID job = UUID.randomUUID();
        UUID candidate = UUID.randomUUID();
        String sub = submittal(FIRM, job, candidate);

        // Waiting for approval: nothing reaches Bullhorn.
        assertThat(sync.run().error()).isNull();
        assertThat(BULLHORN.submissions).isEmpty();

        // Approved, but the candidate and job aren't linked yet: skipped, not guessed.
        mvc.perform(as(post("/api/v1/submittals/{id}/approve", sub), FIRM)).andExpect(status().isOk());
        assertThat(sync.run().pushed()).isZero();
        assertThat(BULLHORN.submissions).isEmpty();

        // Linked, then a change: the JobSubmission is created in Bullhorn.
        link("Candidate", candidate, 101);
        link("JobOrder", job, 202);
        mvc.perform(as(post("/api/v1/submittals/{id}/client-update", sub), FIRM)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"note\":\"Client is reading it\"}"))
                .andExpect(status().isOk());
        BullhornSyncService.RunResult first = sync.run();
        assertThat(first.error()).isNull();
        assertThat(first.pushed()).isEqualTo(1);
        assertThat(BULLHORN.submissions).hasSize(1);
        long remote = BULLHORN.submissions.keySet().iterator().next();
        Map<String, Object> created = BULLHORN.submissions.get(remote);
        assertThat(created.get("status")).isEqualTo("Submitted");
        assertThat(created.get("candidate")).isEqualTo(Map.of("id", 101));
        assertThat(created.get("jobOrder")).isEqualTo(Map.of("id", 202));
        assertThat(BULLHORN.subscribed).isTrue();

        // Someone moves it in Bullhorn: Insyght records it as a client update.
        BULLHORN.changeInBullhorn(remote, "Interviewing");
        BullhornSyncService.RunResult in = sync.run();
        assertThat(in.applied()).isEqualTo(1);
        assertThat(insyghtStatus(sub)).isEqualTo("INTERVIEW");
        // ...and the change it queued is not sent back over Bullhorn's own word.
        BullhornSyncService.RunResult echo = sync.run();
        assertThat(echo.pushed()).isZero();
        assertThat(BULLHORN.submissions.get(remote).get("status")).isEqualTo("Interviewing");

        // A recruiter records the offer in Insyght: Bullhorn gets the firm's word for it.
        mvc.perform(as(post("/api/v1/submittals/{id}/client-update", sub), FIRM)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"OFFER\"}"))
                .andExpect(status().isOk());
        assertThat(sync.run().pushed()).isEqualTo(1);
        assertThat(BULLHORN.submissions.get(remote).get("status")).isEqualTo("Offer Extended");

        // A word the firm hasn't mapped changes nothing in Insyght.
        BULLHORN.changeInBullhorn(remote, "Sales Rep Review");
        assertThat(sync.run().applied()).isZero();
        assertThat(insyghtStatus(sub)).isEqualTo("OFFER");

        // An expired session logs in again by itself.
        BULLHORN.expireSession();
        BULLHORN.changeInBullhorn(remote, "Client Rejected");
        assertThat(sync.run().error()).isNull();
        assertThat(insyghtStatus(sub)).isEqualTo("CLIENT_PASSED");
        // The change that queued is dropped on the next pass, not echoed back.
        assertThat(sync.run().pushed()).isZero();
        assertThat(BULLHORN.submissions.get(remote).get("status")).isEqualTo("Client Rejected");

        mvc.perform(as(get("/api/v1/integrations/bullhorn"), FIRM))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.thisFirm").value(true))
                .andExpect(jsonPath("$.links").value(org.hamcrest.Matchers.greaterThanOrEqualTo(3)))
                .andExpect(jsonPath("$.pending").value(0))
                .andExpect(jsonPath("$.lastError").doesNotExist());
    }

    @Test
    void otherFirmsAreNeverSynced() throws Exception {
        UUID other = UUID.randomUUID();
        String sub = submittal(other, UUID.randomUUID(), UUID.randomUUID());
        mvc.perform(as(post("/api/v1/submittals/{id}/approve", sub), other)).andExpect(status().isOk());
        mvc.perform(as(get("/api/v1/integrations/bullhorn"), other))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.thisFirm").value(false))
                .andExpect(jsonPath("$.pending").value(0));
        mvc.perform(as(post("/api/v1/integrations/bullhorn/sync"), other)).andExpect(status().isConflict());
    }

    @Test
    void recruitersCannotChangeTheConnection() throws Exception {
        mvc.perform(as(get("/api/v1/integrations/bullhorn"), FIRM).header(TenantIdentityFilter.DEV_ROLES_HEADER, "RECRUITER"))
                .andExpect(status().isForbidden());
    }

    @Test
    void aBullhornIdLinksToOneRecordOnly() throws Exception {
        UUID a = UUID.randomUUID();
        link("Candidate", a, 909);
        mvc.perform(as(post("/api/v1/integrations/bullhorn/links"), FIRM)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("entity", "Candidate", "localId", UUID.randomUUID(), "bullhornId", 909))))
                .andExpect(status().isConflict());
        mvc.perform(as(post("/api/v1/integrations/bullhorn/links"), FIRM)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("entity", "JobSubmission", "localId", a, "bullhornId", 1))))
                .andExpect(status().isBadRequest());
    }
}
