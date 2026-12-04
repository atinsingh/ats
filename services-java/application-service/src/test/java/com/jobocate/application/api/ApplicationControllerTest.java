package com.jobocate.application.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.IntegrationTestBase;
import com.jobocate.application.api.ApplicationController.CreateApplicationRequest;
import com.jobocate.platform.security.TenantIdentityFilter;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

@AutoConfigureMockMvc
class ApplicationControllerTest extends IntegrationTestBase {

    private static final UUID TENANT = UUID.fromString("00000000-0000-0000-0000-00000000aaaa");

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;

    @Test
    void postCreatesApplicationAndReturns201() throws Exception {
        UUID job = UUID.randomUUID();
        UUID candidate = UUID.randomUUID();
        CreateApplicationRequest req = new CreateApplicationRequest(job, candidate, null, null);

        mvc.perform(
                        post("/api/v1/applications")
                                .header(TenantIdentityFilter.DEV_TENANT_HEADER, TENANT.toString())
                                .header("Idempotency-Key", "ctl-1")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(json.writeValueAsBytes(req)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("APPLIED"))
                .andExpect(jsonPath("$.tenantId").value(TENANT.toString()));
    }

    @Test
    void duplicatePostReturns409WithErrorEnvelope() throws Exception {
        UUID job = UUID.randomUUID();
        UUID candidate = UUID.randomUUID();
        CreateApplicationRequest req = new CreateApplicationRequest(job, candidate, null, null);

        mvc.perform(
                        post("/api/v1/applications")
                                .header(TenantIdentityFilter.DEV_TENANT_HEADER, TENANT.toString())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(json.writeValueAsBytes(req)))
                .andExpect(status().isCreated());

        mvc.perform(
                        post("/api/v1/applications")
                                .header(TenantIdentityFilter.DEV_TENANT_HEADER, TENANT.toString())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(json.writeValueAsBytes(req)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("APPLICATION_DUPLICATE"))
                .andExpect(header().exists("Content-Type"));
    }

    @Test
    void missingTenantReturns401() throws Exception {
        UUID job = UUID.randomUUID();
        UUID candidate = UUID.randomUUID();
        CreateApplicationRequest req = new CreateApplicationRequest(job, candidate, null, null);
        mvc.perform(
                        post("/api/v1/applications")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(json.writeValueAsBytes(req)))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void getReturns404ForOtherTenant() throws Exception {
        // Submit under tenant A.
        UUID tenantA = UUID.randomUUID();
        UUID tenantB = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID candidate = UUID.randomUUID();
        CreateApplicationRequest req = new CreateApplicationRequest(job, candidate, null, null);
        var result =
                mvc.perform(
                                post("/api/v1/applications")
                                        .header(
                                                TenantIdentityFilter.DEV_TENANT_HEADER,
                                                tenantA.toString())
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(json.writeValueAsBytes(req)))
                        .andExpect(status().isCreated())
                        .andReturn();
        String body = result.getResponse().getContentAsString();
        String id = json.readTree(body).get("id").asText();

        mvc.perform(
                        get("/api/v1/applications/{id}", id)
                                .header(
                                        TenantIdentityFilter.DEV_TENANT_HEADER,
                                        tenantB.toString()))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("APPLICATION_NOT_FOUND"));
    }

    // IATS-224: reading the firm's applications and moving their stage is recruiter work.
    @Test
    void otherRolesCannotReadOrMoveApplications() throws Exception {
        UUID app = UUID.randomUUID();
        for (String role : new String[] {"INTERVIEWER", "FINANCE_ADMIN", "CANDIDATE"}) {
            mvc.perform(get("/api/v1/applications")
                            .header(TenantIdentityFilter.DEV_TENANT_HEADER, TENANT.toString())
                            .header(TenantIdentityFilter.DEV_ROLES_HEADER, role))
                    .andExpect(status().isForbidden());
            mvc.perform(post("/api/v1/applications/{id}/status", app)
                            .header(TenantIdentityFilter.DEV_TENANT_HEADER, TENANT.toString())
                            .header(TenantIdentityFilter.DEV_ROLES_HEADER, role)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"to\":\"HIRED\"}"))
                    .andExpect(status().isForbidden());
            mvc.perform(post("/api/v1/ai-artifacts/{id}/approve", app)
                            .header(TenantIdentityFilter.DEV_TENANT_HEADER, TENANT.toString())
                            .header(TenantIdentityFilter.DEV_ROLES_HEADER, role))
                    .andExpect(status().isForbidden());
        }
    }

    // IATS-246: candidates apply through the apply link (intake), where the server works out who
    // they are. This route takes the candidate profile from the body, so a candidate token could
    // apply in someone else's name; only recruiters may use it.
    @Test
    void candidateTokenCannotCreateApplications() throws Exception {
        CreateApplicationRequest req =
                new CreateApplicationRequest(UUID.randomUUID(), UUID.randomUUID(), null, null);
        mvc.perform(post("/api/v1/applications")
                        .header(TenantIdentityFilter.DEV_TENANT_HEADER, TENANT.toString())
                        .header(TenantIdentityFilter.DEV_ROLES_HEADER, "CANDIDATE")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(req)))
                .andExpect(status().isForbidden());
    }

    // IATS-246: replaying an idempotency key with a different job or person must not hand back
    // someone else's application.
    @Test
    void idempotencyKeyReplayForAnotherPersonIsRefused() throws Exception {
        UUID job = UUID.randomUUID();
        String key = "replay-" + UUID.randomUUID();
        mvc.perform(post("/api/v1/applications")
                        .header(TenantIdentityFilter.DEV_TENANT_HEADER, TENANT.toString())
                        .header("Idempotency-Key", key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(
                                new CreateApplicationRequest(job, UUID.randomUUID(), null, null))))
                .andExpect(status().isCreated());
        mvc.perform(post("/api/v1/applications")
                        .header(TenantIdentityFilter.DEV_TENANT_HEADER, TENANT.toString())
                        .header("Idempotency-Key", key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(
                                new CreateApplicationRequest(job, UUID.randomUUID(), null, null))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("IDEMPOTENCY_KEY_REUSED"));
    }

    // IATS-246: a recruiter adding someone from the database is recorded as that recruiter.
    @Test
    void recruiterAddedApplicationNamesTheRecruiter() throws Exception {
        UUID recruiter = UUID.randomUUID();
        String body = """
                {"jobId":"%s","candidateProfileId":"%s","source":"IMPORT"}
                """.formatted(UUID.randomUUID(), UUID.randomUUID());
        String res = mvc.perform(post("/api/v1/applications")
                        .header(TenantIdentityFilter.DEV_TENANT_HEADER, TENANT.toString())
                        .header(TenantIdentityFilter.DEV_ROLES_HEADER, "RECRUITER")
                        .header("X-Jobocate-User-Id", recruiter.toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.source").value("IMPORT"))
                .andReturn().getResponse().getContentAsString();
        String id = json.readTree(res).get("id").asText();
        mvc.perform(get("/api/v1/applications/{id}/timeline", id)
                        .header(TenantIdentityFilter.DEV_TENANT_HEADER, TENANT.toString())
                        .header(TenantIdentityFilter.DEV_ROLES_HEADER, "RECRUITER"))
                .andExpect(jsonPath("$[0].actorUserId").value(recruiter.toString()))
                .andExpect(jsonPath("$[0].actorRole").value("RECRUITER"));
    }
}
