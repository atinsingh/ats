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

    @Test
    void aRecruitersConclusionIsCountedAndResetWhenTheSignalsChange() throws Exception {
        UUID t = UUID.randomUUID();
        UUID a = person(t, "Sam Lee", "+1 416 555 0111");
        person(t, "Alex Kim", "416-555-0111");
        UUID b = person(t, "Jo Park", "+1 416 555 0122");
        person(t, "Lee Chan", "416-555-0122");
        UUID c = person(t, "Ri Moss", "+1 416 555 0133");
        person(t, "Ann Fox", "416-555-0133");
        parsed(resume(t, a));
        parsed(resume(t, b));
        parsed(resume(t, c));

        mvc.perform(as(post("/api/v1/candidates/{id}/trust-review/seen", a), t)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"outcome\":\"CONCERN\"}"))
                .andExpect(status().isNoContent());
        mvc.perform(as(post("/api/v1/candidates/{id}/trust-review/seen", b), t)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"outcome\":\"CLEARED\"}"))
                .andExpect(status().isNoContent());
        mvc.perform(as(post("/api/v1/candidates/{id}/trust-review/seen", c), t)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"outcome\":\"MAYBE\"}"))
                .andExpect(status().is4xxClientError());

        mvc.perform(as(get("/api/v1/candidates/trust-review/outcomes"), t))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.waiting").value(1))
                .andExpect(jsonPath("$.concerns").value(1))
                .andExpect(jsonPath("$.cleared").value(1))
                .andExpect(jsonPath("$.seenWithoutOutcome").value(0));
        mvc.perform(as(get("/api/v1/candidates/trust-review/outcomes"), UUID.randomUUID()))
                .andExpect(jsonPath("$.concerns").value(0));

        // New signals bring the person back with no conclusion.
        db.update("UPDATE candidate_trust_flags SET signal_codes = '{}' WHERE candidate_profile_id = ?", a);
        parsed(resume(t, a));
        mvc.perform(as(get("/api/v1/candidates/trust-review/outcomes"), t))
                .andExpect(jsonPath("$.waiting").value(2))
                .andExpect(jsonPath("$.concerns").value(0));
    }
}
