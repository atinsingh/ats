package com.jobocate.candidate.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jobocate.candidate.IntegrationTestBase;
import com.jobocate.platform.security.TenantIdentityFilter;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;

/** IATS-231: a candidate login reaches only its own profile, whatever id the header names. */
@AutoConfigureMockMvc
class MeResumeOwnershipTest extends IntegrationTestBase {

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;

    @Test
    void aCandidateCanListOnlyTheirOwnResumes() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID owner = UUID.randomUUID();
        UUID profile = UUID.randomUUID();
        db.update("INSERT INTO candidate_profiles (id, tenant_id, email, full_name, user_id) VALUES (?, NULL, ?, 'Sam Owner', ?)",
                profile, profile + "@example.test", owner);

        mvc.perform(get("/api/v1/me/resumes")
                        .header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                        .header(TenantIdentityFilter.DEV_USER_HEADER, owner.toString())
                        .header(TenantIdentityFilter.DEV_ROLES_HEADER, "CANDIDATE")
                        .header("X-Jobocate-Candidate-Id", profile.toString()))
                .andExpect(status().isOk());

        mvc.perform(get("/api/v1/me/resumes")
                        .header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                        .header(TenantIdentityFilter.DEV_USER_HEADER, UUID.randomUUID().toString())
                        .header(TenantIdentityFilter.DEV_ROLES_HEADER, "CANDIDATE")
                        .header("X-Jobocate-Candidate-Id", profile.toString()))
                .andExpect(status().isNotFound());
    }
}
