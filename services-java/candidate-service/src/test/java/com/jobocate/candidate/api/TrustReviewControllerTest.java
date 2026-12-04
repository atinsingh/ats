package com.jobocate.candidate.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jobocate.candidate.IntegrationTestBase;
import com.jobocate.platform.security.TenantIdentityFilter;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** IATS-227: Trust is worked out when a resume is read, and flagged people wait in a review list. */
@AutoConfigureMockMvc
class TrustReviewControllerTest extends IntegrationTestBase {

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;

    private UUID person(UUID tenant, String name, String phone) {
        UUID id = UUID.randomUUID();
        db.update("INSERT INTO candidate_profiles (id, tenant_id, email, full_name, phone) VALUES (?, ?, ?, ?, ?)",
                id, tenant, id + "@example.test", name, phone);
        return id;
    }

    private UUID resume(UUID tenant, UUID candidate) {
        UUID id = UUID.randomUUID();
        db.update(
                "INSERT INTO resumes (id, candidate_profile_id, tenant_id, original_filename, mime_type, size_bytes, s3_key) "
                        + "VALUES (?, ?, ?, 'cv.pdf', 'application/pdf', 10, ?)",
                id, candidate, tenant, "k/" + id);
        return id;
    }

    private void parsed(UUID resumeId) throws Exception {
        mvc.perform(post("/internal/v1/resumes/{id}/parsed", resumeId)
                        .header("Authorization", "Bearer jobocate-internal-dev-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"eventId\":\"" + UUID.randomUUID() + "\",\"parsedText\":\"Java developer.\","
                                + "\"structured\":{\"trust_signals\":[]}}"))
                .andExpect(status().isNoContent());
    }

    private MockHttpServletRequestBuilder as(MockHttpServletRequestBuilder req, UUID tenant) {
        return req.header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                .header(TenantIdentityFilter.DEV_USER_HEADER, UUID.randomUUID().toString())
                .header(TenantIdentityFilter.DEV_ROLES_HEADER, "RECRUITER");
    }

    @Test
    void aFlagFoundAtParseTimeWaitsUntilSeenAndOnlyInItsFirm() throws Exception {
        UUID t = UUID.randomUUID();
        UUID flagged = person(t, "Sam Lee", "+1 416 555 0199");
        person(t, "Alex Kim", "416-555-0199");
        UUID clean = person(t, "Pat Doe", "+1 647 555 0100");

        parsed(resume(t, flagged));
        parsed(resume(t, clean));

        mvc.perform(as(get("/api/v1/candidates/trust-review"), t))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].candidateProfileId").value(flagged.toString()))
                .andExpect(jsonPath("$[0].level").value("MEDIUM"))
                .andExpect(jsonPath("$[0].signalCodes[0]").value("SHARED_PHONE"));
        mvc.perform(as(get("/api/v1/candidates/trust-review"), UUID.randomUUID()))
                .andExpect(jsonPath("$.length()").value(0));

        mvc.perform(as(post("/api/v1/candidates/{id}/trust-review/seen", flagged), UUID.randomUUID()))
                .andExpect(status().isNotFound());
        mvc.perform(as(post("/api/v1/candidates/{id}/trust-review/seen", flagged), t))
                .andExpect(status().isNoContent());
        mvc.perform(as(get("/api/v1/candidates/trust-review"), t)).andExpect(jsonPath("$.length()").value(0));

        // The same signals again stay seen.
        parsed(resume(t, flagged));
        mvc.perform(as(get("/api/v1/candidates/trust-review"), t)).andExpect(jsonPath("$.length()").value(0));
    }
}
