package com.jobocate.candidate.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jobocate.candidate.IntegrationTestBase;
import com.jobocate.candidate.infrastructure.persistence.CandidateJpaRepository;
import com.jobocate.candidate.infrastructure.persistence.CandidateProfileEntity;
import com.jobocate.platform.security.TenantIdentityFilter;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

@AutoConfigureMockMvc
class TalentSearchControllerTest extends IntegrationTestBase {

    @Autowired MockMvc mvc;
    @Autowired CandidateJpaRepository candidates;
    @Autowired JdbcTemplate db;

    private CandidateProfileEntity save(
            UUID tenant, String name, String headline, String summary, boolean searchable) {
        CandidateProfileEntity c = new CandidateProfileEntity();
        c.setId(UUID.randomUUID());
        c.setTenantId(tenant);
        c.setFullName(name);
        c.setEmail(UUID.randomUUID() + "@example.test");
        c.setHeadline(headline);
        c.setSummary(summary);
        c.setConsentSearchable(searchable);
        return candidates.saveAndFlush(c);
    }

    private ResultActions search(UUID tenant, String body) throws Exception {
        return mvc.perform(
                post("/api/v1/candidates/search")
                        .header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body));
    }

    private static final String JAVA_KAFKA =
            "{\"titles\":[\"java developer\",\"backend engineer\"],"
                    + "\"skills\":[[\"spring boot\",\"springboot\"],[\"kafka\"]],"
                    + "\"exclude\":[\"intern\"]}";

    @Test
    void ranksTheFirmsOwnCandidatesByMustHavesFound() throws Exception {
        UUID tenant = UUID.randomUUID();
        save(tenant, "All Three", "Senior Java Developer", "Spring Boot and Kafka", true);
        save(tenant, "Two Of Three", "Backend Engineer", "Spring Boot services", true);
        // FR-10.2: a firm may search everyone it holds, but never an erased person.
        save(tenant, "Never Asked", "Backend Engineer", null, false);
        CandidateProfileEntity erased =
                save(tenant, "Erased", "Java Developer", "Spring Boot and Kafka", true);
        erased.markDeleted(java.time.Instant.now());
        candidates.saveAndFlush(erased);
        save(tenant, "Excluded", "Java developer intern", "Spring Boot and Kafka", true);
        save(tenant, "No Match", "Office manager", "Scheduling", true);
        save(UUID.randomUUID(), "Other Tenant", "Java Developer", "Spring Boot and Kafka", true);

        search(tenant, JAVA_KAFKA)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(3))
                .andExpect(jsonPath("$[0].fullName").value("All Three"))
                .andExpect(jsonPath("$[0].found").value(3))
                .andExpect(jsonPath("$[0].of").value(3))
                .andExpect(jsonPath("$[1].fullName").value("Two Of Three"))
                .andExpect(jsonPath("$[1].found").value(2))
                .andExpect(jsonPath("$[2].fullName").value("Never Asked"));
    }

    private void resume(CandidateProfileEntity c, String text) {
        UUID id = UUID.randomUUID();
        db.update(
                "INSERT INTO resumes (id, candidate_profile_id, tenant_id, original_filename, mime_type, size_bytes, s3_key) "
                        + "VALUES (?, ?, ?, 'cv.pdf', 'application/pdf', 10, ?)",
                id, c.getId(), c.getTenantId(), "k/" + id);
        db.update(
                "INSERT INTO resume_parsed_fields (resume_id, candidate_profile_id, parsed_text) VALUES (?, ?, ?)",
                id, c.getId(), text);
    }

    @Test
    void readsResumeTextByWholeWordsAndSaysWhatIsMissing() throws Exception {
        UUID tenant = UUID.randomUUID();
        resume(save(tenant, "In The Resume", "Developer", null, false), "Built Java services on k8s.");
        resume(save(tenant, "Only Javascript", "Developer", null, false), "Built Javascript pages.");
        save(tenant, "International", "International Java consultant", null, false);

        search(tenant, "{\"titles\":[],\"skills\":[[\"java\"],[\"kubernetes\"]],\"exclude\":[\"intern\"]}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].fullName").value("In The Resume"))
                .andExpect(jsonPath("$[0].missing.length()").value(0))
                .andExpect(jsonPath("$[1].fullName").value("International"))
                .andExpect(jsonPath("$[1].matched[0]").value("java"))
                .andExpect(jsonPath("$[1].missing[0]").value("kubernetes"));
    }

    @Test
    void anEmptyQueryFindsNobody() throws Exception {
        UUID tenant = UUID.randomUUID();
        save(tenant, "Anyone", "Java Developer", null, true);
        search(tenant, "{\"titles\":[\" \"],\"skills\":[[]]}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void candidatesCannotSearch() throws Exception {
        mvc.perform(
                        post("/api/v1/candidates/search")
                                .header(TenantIdentityFilter.DEV_TENANT_HEADER, UUID.randomUUID().toString())
                                .header(TenantIdentityFilter.DEV_ROLES_HEADER, "CANDIDATE")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(JAVA_KAFKA))
                .andExpect(status().isForbidden());
    }

    private CandidateProfileEntity livingIn(CandidateProfileEntity c, String city, String region) {
        c.setLocationCity(city);
        c.setLocationRegion(region);
        return candidates.saveAndFlush(c);
    }

    @Test
    void placeAndYearsCountAsMustHavesBesideSkills() throws Exception {
        UUID tenant = UUID.randomUUID();
        resume(livingIn(save(tenant, "Every Field", "Java Developer", null, false), "New York", "NY"), "Java and C++");
        resume(livingIn(save(tenant, "Too Junior", "Java Developer", null, false), "New York", "NY"), "Java and C++");
        resume(livingIn(save(tenant, "Elsewhere", "Java Developer", null, false), "York", "ON"), "Java and C only");
        // The right city with none of the skills is nobody's match.
        resume(livingIn(save(tenant, "Only The City", "Pastry chef", null, false), "New York", "NY"), "Cakes");
        db.update("UPDATE resume_parsed_fields SET total_experience_years = CASE candidate_profile_id "
                + "WHEN (SELECT id FROM candidate_profiles WHERE tenant_id = ? AND full_name = 'Every Field') THEN 7.5 ELSE 2 END "
                + "WHERE candidate_profile_id IN (SELECT id FROM candidate_profiles WHERE tenant_id = ?)", tenant, tenant);

        search(tenant, "{\"titles\":[],\"skills\":[[\"java\"],[\"c++\"]],\"places\":[\"new york\"],\"minYears\":5}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(3))
                .andExpect(jsonPath("$[0].fullName").value("Every Field"))
                .andExpect(jsonPath("$[0].found").value(4))
                .andExpect(jsonPath("$[0].of").value(4))
                .andExpect(jsonPath("$[1].fullName").value("Too Junior"))
                .andExpect(jsonPath("$[1].missing[0]").value("5+ years"))
                // York is not New York, and C is not C++.
                .andExpect(jsonPath("$[2].fullName").value("Elsewhere"))
                .andExpect(jsonPath("$[2].found").value(1));
    }

    private ResultActions list(UUID tenant, String query) throws Exception {
        return mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/v1/candidates" + query)
                .header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString()));
    }

    @Test
    void peopleAreFoundByNameWithoutAccentsOrNearlySpelled() throws Exception {
        UUID tenant = UUID.randomUUID();
        livingIn(save(tenant, "H\u00e9l\u00e8ne Tremblay", "Nurse", null, false), "Montr\u00e9al", "QC");
        save(tenant, "Sam Lee", "100% remote welder", null, false);
        save(UUID.randomUUID(), "Helene Other-Firm", "Nurse", null, false);
        list(tenant, "?q=helene montreal").andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].fullName").value("H\u00e9l\u00e8ne Tremblay"));
        list(tenant, "?q=tremblai").andExpect(jsonPath("$[0].fullName").value("H\u00e9l\u00e8ne Tremblay"));
        // A percent sign is a character here, not "anything".
        list(tenant, "?q=%").andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].fullName").value("Sam Lee"));
        list(tenant, "?limit=1").andExpect(jsonPath("$.length()").value(1));
        list(tenant, "/count").andExpect(jsonPath("$.people").value(2)).andExpect(jsonPath("$.unreadable").value(2));
    }

    @Test
    void searchFollowsEveryChangeAndAnErasedPersonIsGoneAtOnce() throws Exception {
        UUID tenant = UUID.randomUUID();
        String kafka = "{\"titles\":[],\"skills\":[[\"kafka\"]]}";
        CandidateProfileEntity c = save(tenant, "Changing", "Developer", null, false);
        search(tenant, kafka).andExpect(jsonPath("$.length()").value(0));
        resume(c, "Ran Kafka in production.");
        search(tenant, kafka).andExpect(jsonPath("$.length()").value(1));
        db.update("UPDATE resume_parsed_fields SET parsed_text = 'Ran Pulsar.' WHERE candidate_profile_id = ?", c.getId());
        search(tenant, kafka).andExpect(jsonPath("$.length()").value(0));
        db.update("UPDATE resume_parsed_fields SET parsed_text = 'Kafka again.' WHERE candidate_profile_id = ?", c.getId());
        db.update("UPDATE candidate_profiles SET deleted_at = now() WHERE id = ?", c.getId());
        search(tenant, kafka).andExpect(jsonPath("$.length()").value(0));
        org.assertj.core.api.Assertions.assertThat(db.queryForObject(
                "SELECT count(*) FROM candidate_search WHERE candidate_profile_id = ?", Integer.class, c.getId())).isZero();
    }
}
