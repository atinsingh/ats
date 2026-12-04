package com.jobocate.job.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jobocate.job.IntegrationTestBase;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

@AutoConfigureMockMvc
class InternalApplyTargetControllerTest extends IntegrationTestBase {

    private static final String TOKEN = "jobocate-internal-dev-token";

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;

    private UUID job(UUID tenant, String status, boolean deleted) {
        UUID id = UUID.randomUUID();
        jdbc.update(
                "INSERT INTO jobs (id, tenant_id, title, description, status, location_city,"
                        + " location_region, employment_type, deleted_at)"
                        + " VALUES (?, ?, 'Java Developer', 'Build services', ?, 'Toronto', 'ON',"
                        + " 'FULL_TIME', " + (deleted ? "now()" : "NULL") + ")",
                id, tenant, status);
        return id;
    }

    private ResultActions lookup(String token, UUID id) throws Exception {
        return mvc.perform(get("/internal/v1/jobs/{id}/apply-target", id)
                .header("Authorization", "Bearer " + token));
    }

    @Test
    void aPublishedJobGivesItsTenantAndPublicFields() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID id = job(tenant, "PUBLISHED", false);
        lookup(TOKEN, id)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.jobId").value(id.toString()))
                .andExpect(jsonPath("$.tenantId").value(tenant.toString()))
                .andExpect(jsonPath("$.title").value("Java Developer"))
                .andExpect(jsonPath("$.location").value("Toronto, ON"))
                .andExpect(jsonPath("$.employmentType").value("FULL_TIME"));
    }

    @Test
    void jobsNotOpenForApplicationsAreNotFound() throws Exception {
        UUID tenant = UUID.randomUUID();
        lookup(TOKEN, job(tenant, "DRAFT", false)).andExpect(status().isNotFound());
        lookup(TOKEN, job(tenant, "CLOSED", false)).andExpect(status().isNotFound());
        lookup(TOKEN, job(tenant, "ARCHIVED", false)).andExpect(status().isNotFound());
        lookup(TOKEN, job(tenant, "PUBLISHED", true)).andExpect(status().isNotFound());
        lookup(TOKEN, UUID.randomUUID()).andExpect(status().isNotFound());
    }

    @Test
    void needsTheInternalToken() throws Exception {
        lookup("wrong", job(UUID.randomUUID(), "PUBLISHED", false)).andExpect(status().isUnauthorized());
    }
}
