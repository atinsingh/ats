package com.jobocate.candidate.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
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
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;

/** IATS-208: every number in the Database Health Report, for one firm only. */
@AutoConfigureMockMvc
class HealthReportControllerTest extends IntegrationTestBase {

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;

    private UUID person(UUID t, String name, String phone, Instant at) {
        UUID id = UUID.randomUUID();
        db.update("INSERT INTO candidate_profiles (id, tenant_id, email, full_name, phone, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                id, t, id + "@example.test", name, phone, Timestamp.from(at), Timestamp.from(at));
        return id;
    }

    private UUID resume(UUID t, UUID c, String source, String sha, String status, String error, Instant at) {
        UUID id = UUID.randomUUID();
        db.update(
                "INSERT INTO resumes (id, candidate_profile_id, tenant_id, original_filename, mime_type, size_bytes, s3_key, source, "
                        + "content_sha256, parser_status, parser_error, received_at, created_at) "
                        + "VALUES (?, ?, ?, 'cv.pdf', 'application/pdf', 10, ?, ?, ?, ?, ?, ?, ?)",
                id, c, t, "k/" + id, source, sha, status, error, Timestamp.from(at), Timestamp.from(at));
        return id;
    }

    private void parsed(UUID r, UUID c, String structured) {
        db.update("INSERT INTO resume_parsed_fields (resume_id, candidate_profile_id, parsed_text, structured) VALUES (?, ?, 'Java developer', ?::jsonb)",
                r, c, structured);
    }

    @Test
    void reportCountsEverySectionForThisFirmOnly() throws Exception {
        UUID t = UUID.randomUUID();
        Instant now = Instant.now();
        Instant old = now.minus(1000, ChronoUnit.DAYS);

        UUID a = person(t, "Ann One", "+1 416 555 0100", now);
        parsed(resume(t, a, "APPLY_LINK", "dup", "PARSED", null, now), a,
                "{\"trust_signals\":[{\"code\":\"HIDDEN_INSTRUCTIONS\",\"severity\":\"high\"}]}");
        UUID b = person(t, "Bob Two", "416-555-0100", old); // same phone, different name; past retention
        parsed(resume(t, b, "IMPORT", "dup", "PARSED", null, old), b, "{}"); // same file as Ann
        UUID c = person(t, "Cy Three", null, now);
        resume(t, c, "IMPORT", null, "FAILED", "The PDF has no text layer.", now);
        person(t, "Di Four", null, now); // no resume, no phone
        db.update("INSERT INTO privacy_requests (id, tenant_id, candidate_profile_id, kind, received_at, due_at) VALUES (?, ?, ?, 'ACCESS', ?, ?)",
                UUID.randomUUID(), t, a, Timestamp.from(old), Timestamp.from(old.plus(30, ChronoUnit.DAYS)));

        // Another firm's data must not count anywhere.
        UUID t2 = UUID.randomUUID();
        UUID x = person(t2, "Other Firm", "+1 416 555 0100", now);
        resume(t2, x, "IMPORT", "dup", "FAILED", "The PDF has no text layer.", now);

        mvc.perform(get("/api/v1/reports/database-health")
                        .header(TenantIdentityFilter.DEV_TENANT_HEADER, t.toString())
                        .header(TenantIdentityFilter.DEV_ROLES_HEADER, "RECRUITER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.size.people").value(4))
                .andExpect(jsonPath("$.size.resumes").value(3))
                .andExpect(jsonPath("$.size.peopleAddedLast30Days").value(3))
                .andExpect(jsonPath("$.size.resumesReceivedLast30Days").value(2))
                .andExpect(jsonPath("$.size.resumesBySource.IMPORT").value(2))
                .andExpect(jsonPath("$.size.resumesBySource.APPLY_LINK").value(1))
                .andExpect(jsonPath("$.readability.peopleWithReadableResume").value(2))
                .andExpect(jsonPath("$.readability.peopleWithOnlyUnreadable").value(1))
                .andExpect(jsonPath("$.readability.peopleWithNoResume").value(1))
                .andExpect(jsonPath("$.readability.topFailureReasons['The PDF has no text layer.']").value(1))
                .andExpect(jsonPath("$.readability.summary").value("50% of people have a resume we can read and rate; 1 has only unreadable files and 1 has no resume."))
                .andExpect(jsonPath("$.duplicates.sameFileUnderSeveralPeople").value(1))
                .andExpect(jsonPath("$.duplicates.samePhoneDifferentNames").value(1))
                .andExpect(jsonPath("$.duplicates.resumesWithHighTrustSignal").value(1))
                .andExpect(jsonPath("$.contactGaps.peopleWithoutPhone").value(2))
                .andExpect(jsonPath("$.privacy.peoplePastRetention").value(1))
                .andExpect(jsonPath("$.privacy.openRequests").value(1))
                .andExpect(jsonPath("$.privacy.overdueRequests").value(1))
                .andExpect(jsonPath("$.privacy.summary").value("1 person is past your retention rule; open privacy requests: 1 (1 overdue)."));
    }
}
