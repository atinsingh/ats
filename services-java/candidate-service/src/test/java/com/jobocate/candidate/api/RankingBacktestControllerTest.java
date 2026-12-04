package com.jobocate.candidate.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jobocate.candidate.IntegrationTestBase;
import com.jobocate.platform.security.TenantIdentityFilter;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;
import org.hamcrest.Matchers;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * IATS-213: replay a past order against the vault as it was, and compare where the placed person
 * lands under Fit and under a newest-first keyword search. Synthetic people only.
 */
@AutoConfigureMockMvc
class RankingBacktestControllerTest extends IntegrationTestBase {

    private static final String ORDER =
            "{\"required\":[\"Java\",\"Kafka\"],\"niceToHave\":[\"AWS\"],\"minYears\":5}";

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;

    private UUID person(UUID tenant, String name, String text, Double years, String received) {
        UUID id = UUID.randomUUID();
        db.update("INSERT INTO candidate_profiles (id, tenant_id, email, full_name) VALUES (?, ?, ?, ?)",
                id, tenant, id + "@example.test", name);
        UUID resume = UUID.randomUUID();
        db.update(
                "INSERT INTO resumes (id, candidate_profile_id, tenant_id, original_filename, mime_type, size_bytes, s3_key, received_at) "
                        + "VALUES (?, ?, ?, 'cv.pdf', 'application/pdf', 10, ?, ?)",
                resume, id, tenant, "k/" + resume, Timestamp.from(Instant.parse(received)));
        db.update(
                "INSERT INTO resume_parsed_fields (resume_id, candidate_profile_id, parsed_text, total_experience_years) "
                        + "VALUES (?, ?, ?, ?)",
                resume, id, text, years);
        return id;
    }

    private MockHttpServletRequestBuilder as(UUID tenant, String body) {
        return post("/api/v1/fit/backtest")
                .header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                .header(TenantIdentityFilter.DEV_ROLES_HEADER, "RECRUITER")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body);
    }

    @Test
    void placedPersonRanksFirstOnFitButLowOnNewestFirstKeywordSearch() throws Exception {
        UUID t = UUID.randomUUID();
        UUID placed = person(t, "Placed Person", "Java and Kafka on AWS for 8 years.", 8.0, "2025-01-10T00:00:00Z");
        person(t, "Newer A", "Java and Kafka, junior.", 2.0, "2025-11-01T00:00:00Z");
        person(t, "Newer B", "Kafka streams in Java.", 1.0, "2025-11-02T00:00:00Z");
        person(t, "Newer C", "Java, Kafka.", 3.0, "2025-11-03T00:00:00Z");
        person(t, "Chef", "Pastry chef.", 9.0, "2025-11-04T00:00:00Z");
        // Received after the order: must not count, or it would tie with the placed person.
        person(t, "Later Applicant", "Java and Kafka on AWS for 10 years.", 10.0, "2026-03-01T00:00:00Z");
        UUID otherFirm = person(UUID.randomUUID(), "Other Firm", "Java Kafka AWS 9 years.", 9.0, "2025-01-01T00:00:00Z");

        String body = """
                {"k":2,"cases":[
                  {"label":"Order 1","asOf":"2026-01-01T00:00:00Z","requirements":%s,"placedCandidateIds":["%s"]},
                  {"label":"Order 2","asOf":"2026-01-01T00:00:00Z","requirements":%s,"placedCandidateIds":["%s"]}
                ]}""".formatted(ORDER, placed, ORDER, otherFirm);

        mvc.perform(as(t, body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.cases[0].vaultSize").value(5))
                .andExpect(jsonPath("$.cases[0].keywordMatches").value(4))
                .andExpect(jsonPath("$.cases[0].placed[0].inVaultAtTime").value(true))
                .andExpect(jsonPath("$.cases[0].placed[0].fitRank").value(1))
                .andExpect(jsonPath("$.cases[0].placed[0].fitScore").value(100))
                .andExpect(jsonPath("$.cases[0].placed[0].keywordRank").value(4))
                .andExpect(jsonPath("$.cases[0].winner").value("FIT"))
                // Another firm's person is never found in this firm's vault.
                .andExpect(jsonPath("$.cases[1].placed[0].inVaultAtTime").value(false))
                .andExpect(jsonPath("$.cases[1].winner").value("NEITHER"))
                .andExpect(jsonPath("$.summary.cases").value(2))
                .andExpect(jsonPath("$.summary.k").value(2))
                .andExpect(jsonPath("$.summary.fit.hitsAtK").value(1))
                .andExpect(jsonPath("$.summary.keyword.hitsAtK").value(0))
                .andExpect(jsonPath("$.summary.fit.mrr").value(0.5))
                .andExpect(jsonPath("$.summary.keyword.mrr").value(0.125))
                .andExpect(jsonPath("$.summary.fitWins").value(1))
                .andExpect(jsonPath("$.summary.casesWithNoPlacedInVault").value(1))
                .andExpect(jsonPath("$.note").value(Matchers.containsString("not advice about any person")));
    }

    @Test
    void aDatedCaseIgnoresTodaysHeadline() throws Exception {
        // IATS-229: the headline was rewritten after the placement and names every skill; the resume of
        // the time does not, so the dated case must not give credit for the headline.
        UUID t = UUID.randomUUID();
        UUID placed = person(t, "Placed Person", "Pastry chef.", 8.0, "2025-01-10T00:00:00Z");
        db.update("UPDATE candidate_profiles SET headline = 'Java Kafka AWS engineer' WHERE id = ?", placed);
        String body = """
                {"cases":[{"label":"Order 1","asOf":"2026-01-01T00:00:00Z","requirements":%s,"placedCandidateIds":["%s"]}]}"""
                .formatted(ORDER, placed);
        mvc.perform(as(t, body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.cases[0].placed[0].fitScore").value(Matchers.lessThan(50)));
    }

    @Test
    void withoutADateTheLaterApplicantCountsAndTiesGoAgainstFit() throws Exception {
        UUID t = UUID.randomUUID();
        UUID placed = person(t, "Placed Person", "Java and Kafka on AWS for 8 years.", 8.0, "2025-01-10T00:00:00Z");
        person(t, "Later Applicant", "Java and Kafka on AWS for 10 years.", 10.0, "2026-03-01T00:00:00Z");
        String body = """
                {"cases":[{"label":"Order 1","requirements":%s,"placedCandidateIds":["%s"]}]}""".formatted(ORDER, placed);
        mvc.perform(as(t, body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.summary.k").value(10))
                .andExpect(jsonPath("$.cases[0].vaultSize").value(2))
                .andExpect(jsonPath("$.cases[0].placed[0].fitRank").value(2))
                .andExpect(jsonPath("$.cases[0].placed[0].keywordRank").value(2))
                .andExpect(jsonPath("$.cases[0].winner").value("TIE"));
    }

    @Test
    void badRequestsAreRejected() throws Exception {
        UUID t = UUID.randomUUID();
        mvc.perform(as(t, "{\"cases\":[]}")).andExpect(status().isUnprocessableEntity());
        mvc.perform(as(t, "{\"cases\":[{\"label\":\"x\",\"requirements\":" + ORDER + ",\"placedCandidateIds\":[]}]}"))
                .andExpect(status().isUnprocessableEntity());
        mvc.perform(as(t, "{\"k\":0,\"cases\":[{\"label\":\"x\",\"requirements\":" + ORDER
                        + ",\"placedCandidateIds\":[\"" + UUID.randomUUID() + "\"]}]}"))
                .andExpect(status().isUnprocessableEntity());
    }
}
