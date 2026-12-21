package com.jobocate.candidate.api;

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

/** IATS-206: the firm's own vault ranked for an order, with reasons, never another firm's people. */
@AutoConfigureMockMvc
class FitControllerTest extends IntegrationTestBase {

    private static final String ORDER =
            "{\"required\":[\"Java\",\"Kafka\"],\"niceToHave\":[\"AWS\"],\"minYears\":5}";

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;

    private UUID person(UUID tenant, String name, String text, Double years) {
        UUID id = UUID.randomUUID();
        db.update("INSERT INTO candidate_profiles (id, tenant_id, email, full_name) VALUES (?, ?, ?, ?)",
                id, tenant, id + "@example.test", name);
        UUID resume = UUID.randomUUID();
        db.update(
                "INSERT INTO resumes (id, candidate_profile_id, tenant_id, original_filename, mime_type, size_bytes, s3_key) "
                        + "VALUES (?, ?, ?, 'cv.pdf', 'application/pdf', 10, ?)",
                resume, id, tenant, "k/" + resume);
        if (text != null) {
            db.update(
                    "INSERT INTO resume_parsed_fields (resume_id, candidate_profile_id, parsed_text, total_experience_years) "
                            + "VALUES (?, ?, ?, ?)",
                    resume, id, text, years);
        }
        return id;
    }

    private MockHttpServletRequestBuilder as(MockHttpServletRequestBuilder req, UUID tenant) {
        return req.header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                .header(TenantIdentityFilter.DEV_ROLES_HEADER, "RECRUITER")
                .contentType(MediaType.APPLICATION_JSON);
    }

    @Test
    void rankOrdersByFitWithReasonsAndCountsUnreadableResumes() throws Exception {
        UUID t = UUID.randomUUID();
        UUID best = person(t, "Best Fit", "Java and Kafka on AWS for 9 years.", 9.0);
        UUID partial = person(t, "Partial Fit", "Java developer, 3 years.", 3.0);
        person(t, "No Match", "Pastry chef.", 4.0);
        person(t, "Unreadable", null, null);
        UUID t2 = UUID.randomUUID();
        person(t2, "Other Firm", "Java and Kafka on AWS for 9 years.", 9.0);

        mvc.perform(as(post("/api/v1/fit/rank"), t).content(ORDER))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.results.length()").value(2))
                .andExpect(jsonPath("$.results[0].candidateProfileId").value(best.toString()))
                .andExpect(jsonPath("$.results[0].score").value(100))
                .andExpect(jsonPath("$.results[0].trustLevel").value("NONE_FOUND"))
                .andExpect(jsonPath("$.results[1].candidateProfileId").value(partial.toString()))
                .andExpect(jsonPath("$.results[1].missingRequired[0]").value("kafka"))
                .andExpect(jsonPath("$.results[1].years").value("NOT_MET"))
                .andExpect(jsonPath("$.notScoredUnreadable").value(1))
                .andExpect(jsonPath("$.note").value(org.hamcrest.Matchers.containsString("a person decides")));
    }

    @Test
    void oneCandidateFitHasEvidenceAndAnotherFirmIsNotFound() throws Exception {
        UUID t = UUID.randomUUID();
        UUID c = person(t, "Best Fit", "Java and Kafka on AWS for 9 years.", 9.0);
        mvc.perform(as(post("/api/v1/candidates/{id}/fit", c), t).content(ORDER))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.matched[0].skill").value("java"))
                .andExpect(jsonPath("$.matched[0].evidence").value(org.hamcrest.Matchers.containsString("Java and Kafka")));
        mvc.perform(as(post("/api/v1/candidates/{id}/fit", c), UUID.randomUUID()).content(ORDER))
                .andExpect(status().isNotFound());
    }

    @Test
    void applicantsBatchKeepsRequestOrderAndLeavesOutOtherFirms() throws Exception {
        UUID t = UUID.randomUUID();
        UUID partial = person(t, "Partial Fit", "Java developer, 3 years.", 3.0);
        UUID unreadable = person(t, "Unreadable", null, null);
        UUID best = person(t, "Best Fit", "Java and Kafka on AWS for 9 years.", 9.0);
        UUID other = person(UUID.randomUUID(), "Other Firm", "Java and Kafka on AWS for 9 years.", 9.0);
        String body = "{\"candidateIds\":[\"%s\",\"%s\",\"%s\",\"%s\",\"%s\"],\"requirements\":%s}"
                .formatted(partial, other, unreadable, best, UUID.randomUUID(), ORDER);

        mvc.perform(as(post("/api/v1/fit/candidates"), t).content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(3))
                .andExpect(jsonPath("$[0].candidateProfileId").value(partial.toString()))
                .andExpect(jsonPath("$[0].fullName").value("Partial Fit"))
                .andExpect(jsonPath("$[1].candidateProfileId").value(unreadable.toString()))
                .andExpect(jsonPath("$[1].confidence").value("LOW"))
                .andExpect(jsonPath("$[2].score").value(100))
                .andExpect(jsonPath("$[2].trustLevel").value("NONE_FOUND"));
    }

    @Test
    void applicantsBatchWithoutRequirementsStillNamesPeopleAndTrust() throws Exception {
        UUID t = UUID.randomUUID();
        UUID c = person(t, "Named Person", "Java.", 2.0);
        mvc.perform(as(post("/api/v1/fit/candidates"), t).content("{\"candidateIds\":[\"" + c + "\"]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].fullName").value("Named Person"))
                .andExpect(jsonPath("$[0].trustLevel").value("NONE_FOUND"))
                .andExpect(jsonPath("$[0].missingInformation[0]").value(org.hamcrest.Matchers.containsString("not measured")));
    }

    @Test
    void applicantsBatchNeedsIds() throws Exception {
        mvc.perform(as(post("/api/v1/fit/candidates"), UUID.randomUUID())
                        .content("{\"candidateIds\":[],\"requirements\":" + ORDER + "}"))
                .andExpect(status().isUnprocessableEntity());
    }

    @Test
    void anOrderWithNoSkillsIsRejected() throws Exception {
        mvc.perform(as(post("/api/v1/fit/rank"), UUID.randomUUID()).content("{\"required\":[]}"))
                .andExpect(status().isUnprocessableEntity());
    }

    @Test
    void anExcludedWordLeavesPeopleOutBeforeTheTopIsPicked() throws Exception {
        UUID t = UUID.randomUUID();
        // More people with the excluded word than one search reads, all newer than the one we want.
        UUID wanted = person(t, "No Java", "Spring Boot services in Kotlin.", 5.0);
        for (int i = 0; i < 120; i++) person(t, "Java " + i, "Java and Spring Boot services.", 5.0);
        mvc.perform(as(post("/api/v1/fit/rank"), t)
                        .content("{\"required\":[\"spring boot\"],\"niceToHave\":[],\"exclude\":[\"java\"]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.results.length()").value(1))
                .andExpect(jsonPath("$.results[0].candidateProfileId").value(wanted.toString()));
    }
}
