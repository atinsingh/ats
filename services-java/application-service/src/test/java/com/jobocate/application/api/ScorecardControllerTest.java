package com.jobocate.application.api;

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
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@AutoConfigureMockMvc
class ScorecardControllerTest extends IntegrationTestBase {

    private static final String ANA = "44444444-4444-4444-4444-444444444401";
    private static final String BEN = "44444444-4444-4444-4444-444444444402";
    private static final String RECRUITER = "44444444-4444-4444-4444-444444444403";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;

    private ResultActions as(String user, UUID tenant, MockHttpServletRequestBuilder b, Object body)
            throws Exception {
        b.header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString());
        if (user != null) b.header(TenantIdentityFilter.DEV_USER_HEADER, user);
        if (body != null) b.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(body));
        return mvc.perform(b);
    }

    private String field(ResultActions r, String name) throws Exception {
        return json.readTree(r.andReturn().getResponse().getContentAsString()).get(name).asText();
    }

    private static Map<String, Object> area(String key, String name) {
        return Map.of(
                "key", key,
                "name", name,
                "rubric", Map.of("1", "None", "2", "Some", "3", "Solid", "4", "Expert"));
    }

    /** An application on a job with a two-area kit, and one interview that ended an hour ago. */
    private record Setup(UUID tenant, String app, String kit, String interview) {}

    private Setup setup(Instant start) throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        Map<String, Object> kit = new LinkedHashMap<>();
        kit.put("jobId", job.toString());
        kit.put("name", "Technical");
        kit.put("interviewType", "TECHNICAL");
        kit.put("durationMinutes", 60);
        kit.put("focusAreas", List.of(area("java", "Java"), area("design", "System design")));
        String kitId =
                field(as(RECRUITER, tenant, post("/api/v1/interview-kits"), kit).andExpect(status().isCreated()), "id");
        String app =
                field(
                        as(RECRUITER, tenant, post("/api/v1/applications"),
                                new CreateApplicationRequest(job, UUID.randomUUID(), null, null)),
                        "id");
        Map<String, Object> req = new LinkedHashMap<>();
        req.put("applicationId", app);
        req.put("type", "TECHNICAL");
        req.put("scheduledStart", start.toString());
        req.put("scheduledEnd", start.plus(60, ChronoUnit.MINUTES).toString());
        req.put("kitId", kitId);
        String interview =
                field(as(RECRUITER, tenant, post("/api/v1/interviews"), req).andExpect(status().isCreated()), "id");
        as(RECRUITER, tenant, put("/api/v1/interviews/{id}/panel", interview), Map.of("userIds", List.of(ANA, BEN)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.interviewers.length()").value(2));
        return new Setup(tenant, app, kitId, interview);
    }

    private static Map<String, Object> card(Integer java, String javaNote, String rec) {
        Map<String, Object> javaScore = new LinkedHashMap<>();
        javaScore.put("area", "java");
        javaScore.put("score", java);
        javaScore.put("note", javaNote);
        Map<String, Object> design = new LinkedHashMap<>();
        design.put("area", "design");
        design.put("score", null);
        Map<String, Object> c = new LinkedHashMap<>();
        c.put("scores", List.of(javaScore, design));
        c.put("recommendation", rec);
        c.put("summary", "Walked through a real outage they fixed.");
        return c;
    }

    private static Instant hoursAgo(long h) {
        return Instant.now().minus(h, ChronoUnit.HOURS).truncatedTo(ChronoUnit.SECONDS);
    }

    @Test
    void panelMembersSeeColleaguesOnlyAfterSubmitting() throws Exception {
        Setup s = setup(hoursAgo(2));

        as(ANA, s.tenant(), post("/api/v1/interviews/{id}/feedback", s.interview()), card(3, "Explained GC tuning with numbers", "HIRE"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.interviewerUserId").value(ANA))
                .andExpect(jsonPath("$.kitId").value(s.kit()));

        // Ben has not submitted: he sees no scorecards yet, and knows why.
        as(BEN, s.tenant(), get("/api/v1/interviews/{id}/feedback", s.interview()), null)
                .andExpect(jsonPath("$.length()").value(0));
        as(BEN, s.tenant(), get("/api/v1/interviews/{id}/panel", s.interview()), null)
                .andExpect(jsonPath("$.hiddenUntilYouSubmit").value(true))
                .andExpect(jsonPath("$.interviewers[0].submitted").value(true))
                .andExpect(jsonPath("$.interviewers[1].submitted").value(false));
        as(BEN, s.tenant(), get("/api/v1/interviews/debrief").param("applicationId", s.app()), null)
                .andExpect(jsonPath("$[0].hiddenUntilYouSubmit").value(true))
                .andExpect(jsonPath("$[0].scorecards.length()").value(0))
                .andExpect(jsonPath("$[0].areas[0].scores.length()").value(0));

        // A recruiter who is not on the panel sees everything.
        as(RECRUITER, s.tenant(), get("/api/v1/interviews/{id}/feedback", s.interview()), null)
                .andExpect(jsonPath("$.length()").value(1));

        as(BEN, s.tenant(), post("/api/v1/interviews/{id}/feedback", s.interview()), card(2, "Needed hints on threads", "NO_HIRE"))
                .andExpect(status().isCreated());
        as(BEN, s.tenant(), get("/api/v1/interviews/debrief").param("applicationId", s.app()), null)
                .andExpect(jsonPath("$[0].kitName").value("Technical"))
                .andExpect(jsonPath("$[0].hiddenUntilYouSubmit").value(false))
                .andExpect(jsonPath("$[0].areas[0].key").value("java"))
                .andExpect(jsonPath("$[0].areas[0].scores.length()").value(2))
                .andExpect(jsonPath("$[0].areas[1].scores[0].score").doesNotExist())
                .andExpect(jsonPath("$[0].scorecards.length()").value(2));
    }

    @Test
    void scorecardsFollowTheKitAndComeOncePerInterviewer() throws Exception {
        Setup s = setup(hoursAgo(2));
        String url = "/api/v1/interviews/{id}/feedback";

        // No evidence behind a score.
        as(ANA, s.tenant(), post(url, s.interview()), card(3, null, null)).andExpect(status().isBadRequest());
        // Kit scores run 1 to 4.
        as(ANA, s.tenant(), post(url, s.interview()), card(5, "x", null)).andExpect(status().isBadRequest());
        // An area that is not in the kit.
        as(ANA, s.tenant(), post(url, s.interview()),
                        Map.of("scores", List.of(Map.of("area", "kotlin", "score", 3, "note", "x"))))
                .andExpect(status().isBadRequest());
        // Nothing scored at all.
        as(ANA, s.tenant(), post(url, s.interview()), card(null, null, null)).andExpect(status().isBadRequest());
        // Not on the panel.
        as(RECRUITER, s.tenant(), post(url, s.interview()), card(3, "x", null))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("INTERVIEW_NOT_ON_PANEL"));
        // No signed-in user.
        as(null, s.tenant(), post(url, s.interview()), card(3, "x", null)).andExpect(status().isBadRequest());

        as(ANA, s.tenant(), post(url, s.interview()), card(4, "Designed the cache layer", null))
                .andExpect(status().isCreated());
        as(ANA, s.tenant(), post(url, s.interview()), card(4, "again", null))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("SCORECARD_DUPLICATE"));
    }

    @Test
    void listsScorecardsDueOnlyForEndedInterviewsIOwe() throws Exception {
        Setup ended = setup(hoursAgo(3));
        Setup upcoming = setup(Instant.now().plus(2, ChronoUnit.HOURS).truncatedTo(ChronoUnit.SECONDS));

        as(ANA, ended.tenant(), get("/api/v1/interviews/scorecards-due"), null)
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].id").value(ended.interview()));
        as(ANA, upcoming.tenant(), get("/api/v1/interviews/scorecards-due"), null)
                .andExpect(jsonPath("$.length()").value(0));

        as(ANA, ended.tenant(), post("/api/v1/interviews/{id}/feedback", ended.interview()), card(3, "Clear", null))
                .andExpect(status().isCreated());
        as(ANA, ended.tenant(), get("/api/v1/interviews/scorecards-due"), null)
                .andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void panelsAreLimitedAndTenantScoped() throws Exception {
        Setup s = setup(hoursAgo(1));
        List<String> eleven = new java.util.ArrayList<>();
        for (int i = 0; i < 11; i++) eleven.add(UUID.randomUUID().toString());
        as(RECRUITER, s.tenant(), put("/api/v1/interviews/{id}/panel", s.interview()), Map.of("userIds", eleven))
                .andExpect(status().isBadRequest());

        as(RECRUITER, s.tenant(), get("/api/v1/interviews/{id}", s.interview()), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.kitId").value(s.kit()))
                .andExpect(jsonPath("$.applicationId").value(s.app()));

        UUID other = UUID.randomUUID();
        as(RECRUITER, other, get("/api/v1/interviews/{id}", s.interview()), null)
                .andExpect(status().isNotFound());
        as(RECRUITER, other, put("/api/v1/interviews/{id}/panel", s.interview()), Map.of("userIds", List.of(ANA)))
                .andExpect(status().isNotFound());
        as(RECRUITER, other, get("/api/v1/interviews/debrief").param("applicationId", s.app()), null)
                .andExpect(jsonPath("$.length()").value(0));
        as(ANA, other, post("/api/v1/interviews/{id}/feedback", s.interview()), card(3, "x", null))
                .andExpect(status().isNotFound());
    }
}
