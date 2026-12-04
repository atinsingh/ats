package com.jobocate.candidate.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jobocate.candidate.IntegrationTestBase;
import com.jobocate.platform.security.TenantIdentityFilter;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** IATS-203: per-firm retention rule, due list, holds and admin purge. */
@AutoConfigureMockMvc
class RetentionControllerTest extends IntegrationTestBase {

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;

    private static MockHttpServletRequestBuilder as(MockHttpServletRequestBuilder req, UUID tenant, String role) {
        return req.header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                .header(TenantIdentityFilter.DEV_ROLES_HEADER, role);
    }

    /** A person whose profile and resume were last touched {@code monthsAgo} months ago. */
    private UUID person(UUID tenant, String name, int monthsAgo) {
        UUID id = UUID.randomUUID();
        Timestamp at = Timestamp.from(Instant.now().minus(monthsAgo * 31L, ChronoUnit.DAYS));
        db.update(
                "INSERT INTO candidate_profiles (id, tenant_id, email, full_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
                id, tenant, id + "@example.test", name, at, at);
        db.update(
                "INSERT INTO resumes (id, candidate_profile_id, tenant_id, original_filename, mime_type, size_bytes, s3_key, "
                        + "received_at, created_at) VALUES (?, ?, ?, 'cv.pdf', 'application/pdf', 10, ?, ?, ?)",
                UUID.randomUUID(), id, tenant, "in-memory/" + tenant + "/" + id + "/cv.pdf", at, at);
        return id;
    }

    private boolean exists(UUID candidate) {
        return db.queryForObject("SELECT count(*) FROM candidate_profiles WHERE id = ?", Integer.class, candidate) == 1;
    }

    @Test
    void ruleDefaultsTo24MonthsAndOnlyAnAdminCanChangeItWithinBounds() throws Exception {
        UUID tenant = UUID.randomUUID();
        mvc.perform(as(get("/api/v1/privacy/retention"), tenant, "RECRUITER"))
                .andExpect(jsonPath("$.retentionMonths").value(24))
                .andExpect(jsonPath("$.isDefault").value(true));
        mvc.perform(as(put("/api/v1/privacy/retention"), tenant, "RECRUITER")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"retentionMonths\":12}"))
                .andExpect(status().isForbidden());
        mvc.perform(as(put("/api/v1/privacy/retention"), tenant, "TENANT_ADMIN")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"retentionMonths\":3}"))
                .andExpect(status().isUnprocessableEntity());
        mvc.perform(as(put("/api/v1/privacy/retention"), tenant, "TENANT_ADMIN")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"retentionMonths\":12}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.retentionMonths").value(12))
                .andExpect(jsonPath("$.isDefault").value(false));
    }

    @Test
    void dueListsOnlyThisFirmsInactivePeopleNotOnHold() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID old = person(tenant, "Old Person", 30);
        UUID recent = person(tenant, "Recent Person", 3);
        UUID held = person(tenant, "Held Person", 30);
        UUID otherFirm = person(UUID.randomUUID(), "Other Firm", 30);
        UUID oldProfileNewResume = person(tenant, "Reapplied Person", 30);
        db.update("UPDATE resumes SET received_at = now() WHERE candidate_profile_id = ?", oldProfileNewResume);

        mvc.perform(as(post("/api/v1/privacy/retention/hold"), tenant, "RECRUITER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"candidateProfileId\":\"" + held + "\",\"until\":\"" + Instant.now().plus(90, ChronoUnit.DAYS) + "\"}"))
                .andExpect(status().isNoContent());

        mvc.perform(as(get("/api/v1/privacy/retention/due"), tenant, "RECRUITER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].candidateProfileId").value(old.toString()))
                .andExpect(jsonPath("$[0].fullName").value("Old Person"));
        assertThat(exists(recent)).isTrue();
        assertThat(exists(otherFirm)).isTrue();
    }

    @Test
    void purgeErasesOnlyDuePeopleAndLeavesProof() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID old = person(tenant, "Old Person", 30);
        UUID recent = person(tenant, "Recent Person", 3);
        UUID otherFirm = person(UUID.randomUUID(), "Other Firm", 30);

        mvc.perform(as(post("/api/v1/privacy/retention/purge"), tenant, "RECRUITER"))
                .andExpect(status().isForbidden());
        assertThat(exists(old)).isTrue();

        mvc.perform(as(post("/api/v1/privacy/retention/purge"), tenant, "TENANT_ADMIN"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.purged").value(1))
                .andExpect(jsonPath("$.stillDue").value(0));

        assertThat(exists(old)).isFalse();
        assertThat(db.queryForObject("SELECT count(*) FROM resumes WHERE candidate_profile_id = ?", Integer.class, old)).isZero();
        assertThat(exists(recent)).isTrue();
        assertThat(exists(otherFirm)).isTrue();
        assertThat(db.queryForObject(
                        "SELECT status FROM privacy_requests WHERE tenant_id = ? AND candidate_profile_id = ? AND kind = 'RETENTION'",
                        String.class, tenant, old))
                .isEqualTo("COMPLETED");
    }

    @Test
    void peopleStillInAPipelineAreNeverPurged() throws Exception {
        // IATS-232: no new resume for 30 months, but an open application or recent interview.
        UUID tenant = UUID.randomUUID();
        UUID open = person(tenant, "Open Application", 30);
        UUID interviewed = person(tenant, "Recent Interview", 30);
        UUID unknown = person(tenant, "Cannot Check", 30);
        com.jobocate.candidate.support.FakeApplicationData.ACTIVITY.put(open,
                new com.jobocate.candidate.support.FakeApplicationData.Pipeline(1, null));
        com.jobocate.candidate.support.FakeApplicationData.ACTIVITY.put(interviewed,
                new com.jobocate.candidate.support.FakeApplicationData.Pipeline(0, java.time.Instant.now().minusSeconds(86_400)));
        com.jobocate.candidate.support.FakeApplicationData.UNREACHABLE.put(unknown, true);

        mvc.perform(as(get("/api/v1/privacy/retention/due"), tenant, "RECRUITER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
        mvc.perform(as(post("/api/v1/privacy/retention/purge"), tenant, "TENANT_ADMIN"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.purged").value(0));
        assertThat(exists(open)).isTrue();
        assertThat(exists(interviewed)).isTrue();
        assertThat(exists(unknown)).isTrue();
    }

    @Test
    void holdOnAnotherFirmsPersonIsNotFound() throws Exception {
        UUID otherFirm = person(UUID.randomUUID(), "Other Firm", 30);
        mvc.perform(as(post("/api/v1/privacy/retention/hold"), UUID.randomUUID(), "RECRUITER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"candidateProfileId\":\"" + otherFirm + "\",\"until\":\"2027-06-01T00:00:00Z\"}"))
                .andExpect(status().isNotFound());
    }
}
