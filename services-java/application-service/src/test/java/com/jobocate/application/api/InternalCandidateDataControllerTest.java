package com.jobocate.application.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jobocate.application.IntegrationTestBase;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;

/** IATS-232: a person's application data for an access request, and their pipeline activity. */
@AutoConfigureMockMvc
class InternalCandidateDataControllerTest extends IntegrationTestBase {

    private static final String TOKEN = "jobocate-internal-dev-token";

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;

    private UUID application(UUID tenant, UUID candidate, String status, String letter) {
        UUID id = UUID.randomUUID();
        db.update("INSERT INTO applications (id, tenant_id, job_id, candidate_profile_id, status, cover_letter_text) VALUES (?, ?, ?, ?, ?, ?)",
                id, tenant, UUID.randomUUID(), candidate, status, letter);
        return id;
    }

    @Test
    void exportsOnlyThisFirmsDataAndCountsOpenApplications() throws Exception {
        UUID tenant = UUID.randomUUID(), other = UUID.randomUUID(), person = UUID.randomUUID();
        application(tenant, person, "APPLIED", "Dear team");
        application(tenant, person, "REJECTED", "Second try");
        application(other, person, "APPLIED", "Other firm");

        mvc.perform(get("/internal/v1/candidates/{c}/personal-data", person)
                        .header("Authorization", "Bearer " + TOKEN)
                        .header("X-Jobocate-Tenant-Id", tenant.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.applications.length()").value(2))
                .andExpect(jsonPath("$.applications[?(@.cover_letter_text == 'Other firm')]").isEmpty())
                .andExpect(jsonPath("$.scorecards").isArray())
                .andExpect(jsonPath("$.backgroundChecks").isArray());

        mvc.perform(get("/internal/v1/candidates/{c}/activity", person)
                        .header("Authorization", "Bearer " + TOKEN)
                        .header("X-Jobocate-Tenant-Id", tenant.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.openApplications").value(1))
                .andExpect(jsonPath("$.lastActivityAt").isNotEmpty());
    }

    @Test
    void needsTheInternalToken() throws Exception {
        mvc.perform(get("/internal/v1/candidates/{c}/activity", UUID.randomUUID())
                        .header("X-Jobocate-Tenant-Id", UUID.randomUUID().toString()))
                .andExpect(status().isUnauthorized());
    }
}
