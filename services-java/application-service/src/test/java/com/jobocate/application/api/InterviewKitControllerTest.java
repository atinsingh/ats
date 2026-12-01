package com.jobocate.application.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.IntegrationTestBase;
import com.jobocate.application.api.ApplicationController.CreateApplicationRequest;
import com.jobocate.platform.security.TenantIdentityFilter;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

@AutoConfigureMockMvc
class InterviewKitControllerTest extends IntegrationTestBase {

    private static final String USER = "33333333-3333-3333-3333-333333333302";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;

    private static Map<String, Object> area(String key, String name) {
        return Map.of(
                "key", key,
                "name", name,
                "description", "What good looks like for " + name,
                "questions", List.of("Tell me about a time you used " + name + ".", " "),
                "rubric",
                        Map.of(
                                "1", "No evidence",
                                "2", "Some evidence with help",
                                "3", "Clear evidence on their own",
                                "4", "Teaches others"));
    }

    private static Map<String, Object> kit(UUID jobId, String name, Object areas) {
        Map<String, Object> req = new LinkedHashMap<>();
        if (jobId != null) req.put("jobId", jobId.toString());
        req.put("name", name);
        req.put("interviewType", "VIDEO");
        req.put("durationMinutes", 45);
        req.put("focusAreas", areas);
        return req;
    }

    private ResultActions send(
            org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder b,
            UUID tenant,
            Object body)
            throws Exception {
        b.header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                .header("X-Jobocate-User-Id", USER);
        if (body != null) {
            b.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(body));
        }
        return mvc.perform(b);
    }

    private String id(ResultActions r) throws Exception {
        return json.readTree(r.andReturn().getResponse().getContentAsString()).get("id").asText();
    }

    @Test
    void buildsAJobLoopInRoundOrder() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        Map<String, Object> second = kit(job, "Technical", List.of(area("java", "Java")));
        second.put("position", 1);
        send(post("/api/v1/interview-kits"), tenant, second).andExpect(status().isCreated());
        Map<String, Object> first =
                kit(job, "Recruiter screen", List.of(area("motivation", "Motivation")));
        first.put("position", 0);
        send(post("/api/v1/interview-kits"), tenant, first)
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.jobId").value(job.toString()))
                .andExpect(jsonPath("$.focusAreas[0].questions.length()").value(1))
                .andExpect(jsonPath("$.focusAreas[0].rubric.4").value("Teaches others"));

        send(get("/api/v1/interview-kits").param("jobId", job.toString()), tenant, null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].name").value("Recruiter screen"))
                .andExpect(jsonPath("$[1].name").value("Technical"));
        // The library holds only kits without a job.
        send(get("/api/v1/interview-kits"), tenant, null)
                .andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void rejectsKitsWithoutAFullRubricOrWithRepeatedKeys() throws Exception {
        UUID tenant = UUID.randomUUID();
        send(post("/api/v1/interview-kits"), tenant, kit(null, "Empty", List.of()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_FAILED"));
        Map<String, Object> noAnchor =
                Map.of(
                        "key", "java",
                        "name", "Java",
                        "rubric", Map.of("1", "a", "2", "b", "3", "c"));
        send(post("/api/v1/interview-kits"), tenant, kit(null, "Short", List.of(noAnchor)))
                .andExpect(status().isBadRequest());
        send(
                        post("/api/v1/interview-kits"),
                        tenant,
                        kit(null, "Twice", List.of(area("java", "Java"), area("java", "Java 2"))))
                .andExpect(status().isBadRequest());
        send(post("/api/v1/interview-kits"), tenant, kit(null, "Bad key", List.of(area("Java!", "Java"))))
                .andExpect(status().isBadRequest());
    }

    @Test
    void copiesALibraryKitIntoAJobAndArchivesWithoutBreakingInterviews() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        String library =
                id(
                        send(
                                        post("/api/v1/interview-kits"),
                                        tenant,
                                        kit(null, "Culture add", List.of(area("teamwork", "Teamwork"))))
                                .andExpect(status().isCreated()));

        String copy =
                id(
                        send(
                                        post("/api/v1/interview-kits/{id}/copy", library),
                                        tenant,
                                        Map.of("jobId", job.toString()))
                                .andExpect(status().isCreated())
                                .andExpect(jsonPath("$.jobId").value(job.toString()))
                                .andExpect(jsonPath("$.focusAreas[0].key").value("teamwork")));

        // Editing the copy leaves the library kit as it was.
        send(put("/api/v1/interview-kits/{id}", copy), tenant, kit(null, "Culture add (Acme)", List.of(area("teamwork", "Teamwork"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Culture add (Acme)"));
        send(get("/api/v1/interview-kits/{id}", library), tenant, null)
                .andExpect(jsonPath("$.name").value("Culture add"));

        // An interview on that job can follow the job's kit.
        String app =
                json.readTree(
                                send(
                                                post("/api/v1/applications"),
                                                tenant,
                                                new CreateApplicationRequest(
                                                        job, UUID.randomUUID(), null, null))
                                        .andReturn()
                                        .getResponse()
                                        .getContentAsString())
                        .get("id")
                        .asText();
        Instant start = Instant.now().plus(3, ChronoUnit.HOURS).truncatedTo(ChronoUnit.SECONDS);
        Map<String, Object> interview = new LinkedHashMap<>();
        interview.put("applicationId", app);
        interview.put("type", "VIDEO");
        interview.put("scheduledStart", start.toString());
        interview.put("scheduledEnd", start.plus(45, ChronoUnit.MINUTES).toString());
        interview.put("kitId", copy);
        send(post("/api/v1/interviews"), tenant, interview)
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.kitId").value(copy));

        // Another job's kit can't be used for this interview.
        String otherJobKit =
                id(
                        send(
                                        post("/api/v1/interview-kits"),
                                        tenant,
                                        kit(UUID.randomUUID(), "Other", List.of(area("x", "X"))))
                                .andExpect(status().isCreated()));
        interview.put("kitId", otherJobKit);
        send(post("/api/v1/interviews"), tenant, interview).andExpect(status().isBadRequest());

        send(delete("/api/v1/interview-kits/{id}", copy), tenant, null)
                .andExpect(status().isNoContent());
        send(get("/api/v1/interview-kits").param("jobId", job.toString()), tenant, null)
                .andExpect(jsonPath("$.length()").value(0));
        send(get("/api/v1/interviews").param("applicationId", app), tenant, null)
                .andExpect(jsonPath("$[0].kitId").value(copy));
        send(put("/api/v1/interview-kits/{id}", copy), tenant, kit(null, "Again", List.of(area("a", "A"))))
                .andExpect(status().isConflict());
    }

    @Test
    void anotherTenantCannotSeeOrUseAKit() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID other = UUID.randomUUID();
        String kitId =
                id(
                        send(
                                        post("/api/v1/interview-kits"),
                                        tenant,
                                        kit(null, "Mine", List.of(area("a", "A"))))
                                .andExpect(status().isCreated()));
        send(get("/api/v1/interview-kits/{id}", kitId), other, null)
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("INTERVIEW_KIT_NOT_FOUND"));
        send(get("/api/v1/interview-kits"), other, null).andExpect(jsonPath("$.length()").value(0));
        send(post("/api/v1/interview-kits/{id}/copy", kitId), other, Map.of("jobId", UUID.randomUUID().toString()))
                .andExpect(status().isNotFound());
        send(delete("/api/v1/interview-kits/{id}", kitId), other, null)
                .andExpect(status().isNotFound());
    }

    @Test
    void aCandidateCannotUseKits() throws Exception {
        mvc.perform(
                        get("/api/v1/interview-kits")
                                .header(TenantIdentityFilter.DEV_TENANT_HEADER, UUID.randomUUID().toString())
                                .header(TenantIdentityFilter.DEV_ROLES_HEADER, "CANDIDATE"))
                .andExpect(status().isForbidden());
    }
}
