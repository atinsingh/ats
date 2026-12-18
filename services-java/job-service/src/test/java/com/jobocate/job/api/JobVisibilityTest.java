package com.jobocate.job.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.job.IntegrationTestBase;
import com.jobocate.job.api.JobController.CreateJobRequest;
import com.jobocate.platform.security.TenantIdentityFilter;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

/** Launch QA: candidates never read draft jobs; staff still do. */
@AutoConfigureMockMvc
class JobVisibilityTest extends IntegrationTestBase {

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;

    @Test
    void candidatesSeeOnlyPublishedJobs() throws Exception {
        UUID tenant = UUID.randomUUID();
        CreateJobRequest req = new CreateJobRequest(
                "Secret draft", null, "A description", null, null, "FULL_TIME", null, null, null,
                null, null, null, null, null, null, null, null, null, List.of());
        String res = mvc.perform(post("/api/v1/jobs")
                                .header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(json.writeValueAsBytes(req)))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String id = json.readTree(res).get("id").asText();

        mvc.perform(get("/api/v1/jobs/{id}", id)
                        .header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                        .header(TenantIdentityFilter.DEV_ROLES_HEADER, "CANDIDATE"))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/jobs?status=DRAFT")
                        .header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                        .header(TenantIdentityFilter.DEV_ROLES_HEADER, "CANDIDATE"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get("/api/v1/jobs/{id}", id)
                        .header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                        .header(TenantIdentityFilter.DEV_ROLES_HEADER, "RECRUITER"))
                .andExpect(status().isOk());
    }
}
