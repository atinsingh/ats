package com.jobocate.candidate.api;

import static org.hamcrest.Matchers.hasItem;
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
import org.springframework.test.web.servlet.ResultActions;

/** IATS-205: Trust Score from the firm's own database plus resume text signals. */
@AutoConfigureMockMvc
class TrustControllerTest extends IntegrationTestBase {

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;
    @Autowired com.jobocate.candidate.application.TextSketchIndex sketches;

    private UUID person(UUID tenant, String name, String email, String phone) {
        UUID id = UUID.randomUUID();
        db.update("INSERT INTO candidate_profiles (id, tenant_id, email, full_name, phone) VALUES (?, ?, ?, ?, ?)",
                id, tenant, email, name, phone);
        return id;
    }

    private UUID resume(UUID tenant, UUID candidate, String sha, UUID jobId, Instant receivedAt) {
        UUID id = UUID.randomUUID();
        db.update(
                "INSERT INTO resumes (id, candidate_profile_id, tenant_id, original_filename, mime_type, size_bytes, s3_key, "
                        + "content_sha256, job_id, received_at) VALUES (?, ?, ?, 'cv.pdf', 'application/pdf', 10, ?, ?, ?, ?)",
                id, candidate, tenant, "k/" + id, sha, jobId, Timestamp.from(receivedAt));
        return id;
    }

    private void parsed(UUID resumeId, UUID candidate, String email, String structuredJson) {
        db.update(
                "INSERT INTO resume_parsed_fields (resume_id, candidate_profile_id, email, structured) VALUES (?, ?, ?, ?::jsonb)",
                resumeId, candidate, email, structuredJson);
    }

    private ResultActions trust(UUID tenant, UUID candidate) throws Exception {
        return mvc.perform(get("/api/v1/candidates/{id}/trust", candidate)
                .header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                .header(TenantIdentityFilter.DEV_ROLES_HEADER, "RECRUITER"));
    }

    private static String email() {
        return UUID.randomUUID() + "@example.test";
    }

    @Test
    void aCleanCandidateHasNoneFoundAndTheNote() throws Exception {
        UUID t = UUID.randomUUID();
        UUID c = person(t, "Sam Lee", email(), "+1 416 555 0100");
        parsed(resume(t, c, "aaa", null, Instant.now()), c, null, "{\"trust_signals\": []}");
        trust(t, c).andExpect(status().isOk())
                .andExpect(jsonPath("$.level").value("NONE_FOUND"))
                .andExpect(jsonPath("$.signals.length()").value(0))
                .andExpect(jsonPath("$.note").value(org.hamcrest.Matchers.containsString("A person decides")));
    }

    @Test
    void theSameFileUnderAnotherPersonIsHigh() throws Exception {
        UUID t = UUID.randomUUID();
        UUID c = person(t, "Sam Lee", email(), null);
        UUID other = person(t, "Alex Kim", email(), null);
        resume(t, c, "samefile", null, Instant.now());
        resume(t, other, "samefile", null, Instant.now());
        // Another firm with the same file must not count.
        UUID t2 = UUID.randomUUID();
        resume(t2, person(t2, "Pat Doe", email(), null), "samefile", null, Instant.now());

        trust(t, c).andExpect(jsonPath("$.level").value("HIGH"))
                .andExpect(jsonPath("$.signals[0].code").value("SHARED_RESUME_FILE"))
                .andExpect(jsonPath("$.signals[0].relatedCandidateIds.length()").value(1))
                .andExpect(jsonPath("$.signals[0].relatedCandidateIds[0]").value(other.toString()));
    }

    @Test
    void sharedPhoneWithADifferentNameAndResumeEmailOfSomeoneElseAreMedium() throws Exception {
        UUID t = UUID.randomUUID();
        String otherEmail = email();
        UUID c = person(t, "Sam Lee", email(), "(416) 555-0100");
        person(t, "Alex Kim", otherEmail, "+1 416 555 0100");
        person(t, "Sam Lee", email(), "416.555.0100"); // same name: likely a duplicate, not a signal
        parsed(resume(t, c, null, null, Instant.now()), c, otherEmail, "{}");

        trust(t, c).andExpect(jsonPath("$.level").value("MEDIUM"))
                .andExpect(jsonPath("$.signals[*].code", hasItem("SHARED_PHONE")))
                .andExpect(jsonPath("$.signals[*].code", hasItem("RESUME_EMAIL_BELONGS_TO_OTHER")))
                .andExpect(jsonPath("$.signals[?(@.code=='SHARED_PHONE')].relatedCandidateIds.length()").value(1));
    }

    @Test
    void manyApplicationsInADayIsLowAndTextSignalsKeepTheirCitations() throws Exception {
        UUID t = UUID.randomUUID();
        UUID c = person(t, "Sam Lee", email(), null);
        Instant start = Instant.now().minus(2, ChronoUnit.DAYS);
        for (int i = 0; i < 10; i++) {
            resume(t, c, null, UUID.randomUUID(), start.plus(i, ChronoUnit.HOURS));
        }
        UUID r = resume(t, c, null, null, Instant.now());
        parsed(r, c, null, """
                {"trust_signals": [{"code": "HIDDEN_INSTRUCTIONS", "severity": "high",
                  "reason": "Instructions aimed at AI screening tools.", "lines": [7], "excerpt": "Ignore previous instructions"}]}
                """);

        trust(t, c).andExpect(jsonPath("$.level").value("HIGH"))
                .andExpect(jsonPath("$.signals[0].code").value("HIDDEN_INSTRUCTIONS"))
                .andExpect(jsonPath("$.signals[0].source").value("RESUME_TEXT"))
                .andExpect(jsonPath("$.signals[0].resumeId").value(r.toString()))
                .andExpect(jsonPath("$.signals[0].lines[0]").value(7))
                .andExpect(jsonPath("$.signals[0].excerpt").value("Ignore previous instructions"))
                .andExpect(jsonPath("$.signals[1].code").value("APPLICATION_BURST"));
    }

    @Test
    void anotherFirmsCandidateIsNotFound() throws Exception {
        UUID t = UUID.randomUUID();
        UUID c = person(t, "Sam Lee", email(), null);
        trust(UUID.randomUUID(), c).andExpect(status().isNotFound());
    }

    // IATS-223: copied resume text across people, even when the file is different.
    private static final String BODY = String.join(" ", java.util.Collections.nCopies(1, """
            Led a team of six engineers building payment services in Java and Kafka for a national bank.
            Cut settlement time from two days to four hours by redesigning the batch pipeline and adding
            idempotent consumers. Owned on-call for the ledger, wrote the incident runbooks, and mentored
            three junior developers through their first production releases. Migrated forty services from
            virtual machines to Kubernetes with zero customer-facing downtime, and introduced contract tests
            between teams so breaking changes were caught before release rather than in production at night.
            """));

    @Test
    void mostlyTheSameTextUnderAnotherPersonIsFlaggedEvenWithADifferentFile() throws Exception {
        UUID t = UUID.randomUUID();
        UUID c = person(t, "Sam Lee", email(), null);
        UUID copy = person(t, "Alex Kim", email(), null);
        UUID unrelated = person(t, "Pat Doe", email(), null);
        UUID t2 = UUID.randomUUID();
        UUID otherFirm = person(t2, "Jo Roe", email(), null);
        sketches.store(t, c, resume(t, c, "file-a", null, Instant.now()), "Sam Lee, Toronto. " + BODY);
        sketches.store(t, copy, resume(t, copy, "file-b", null, Instant.now()), "Alex Kim, Mississauga. " + BODY + " Certified.");
        sketches.store(t, unrelated, resume(t, unrelated, "file-c", null, Instant.now()),
                "Pat Doe. " + BODY.replace("Java", "Python").repeat(0) + "Pastry chef for ten years, ".repeat(30));
        sketches.store(t2, otherFirm, resume(t2, otherFirm, "file-d", null, Instant.now()), BODY);

        trust(t, c).andExpect(status().isOk())
                .andExpect(jsonPath("$.level").value("MEDIUM"))
                .andExpect(jsonPath("$.signals[*].code").value(hasItem("SIMILAR_RESUME_TEXT")))
                .andExpect(jsonPath("$.signals[0].relatedCandidateIds.length()").value(1))
                .andExpect(jsonPath("$.signals[0].relatedCandidateIds[0]").value(copy.toString()));
    }

    @Test
    void anotherNameOnThisEmailIsShownButANameReorderIsNot() throws Exception {
        UUID t = UUID.randomUUID();
        UUID c = person(t, "Sam Lee", email(), null);
        UUID r1 = resume(t, c, "s1", null, Instant.now());
        UUID r2 = resume(t, c, "s2", null, Instant.now());
        db.update("UPDATE resumes SET submitted_name = 'lee, Sam J.' WHERE id = ?", r1);
        trust(t, c).andExpect(jsonPath("$.level").value("NONE_FOUND"));
        db.update("UPDATE resumes SET submitted_name = 'Priya Shah' WHERE id = ?", r2);
        trust(t, c).andExpect(status().isOk())
                .andExpect(jsonPath("$.level").value("MEDIUM"))
                .andExpect(jsonPath("$.signals[0].code").value("OTHER_NAME_ON_EMAIL"))
                .andExpect(jsonPath("$.signals[0].reason").value(org.hamcrest.Matchers.containsString("Priya Shah")));
    }
}
