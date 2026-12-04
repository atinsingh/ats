package com.jobocate.application.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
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
class InterviewGuestControllerTest extends IntegrationTestBase {

    private static final String TOKEN = "jobocate-internal-dev-token";
    private static final String RECRUITER = "66666666-6666-6666-6666-666666666601";
    private static final String ANA = "66666666-6666-6666-6666-666666666602";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;

    private ResultActions as(String user, UUID tenant, MockHttpServletRequestBuilder b, Object body) throws Exception {
        b.header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                .header(TenantIdentityFilter.DEV_USER_HEADER, user);
        if (body != null) b.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(body));
        return mvc.perform(b);
    }

    private ResultActions guest(String path, Object body) throws Exception {
        return mvc.perform(
                post("/internal/v1/interview-guests/" + path)
                        .header("Authorization", "Bearer " + TOKEN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(body)));
    }

    private JsonNode read(ResultActions r) throws Exception {
        return json.readTree(r.andReturn().getResponse().getContentAsString());
    }

    private record Setup(UUID tenant, String app, String interview) {}

    private Setup setup(Instant start) throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        Map<String, Object> kit = new LinkedHashMap<>();
        kit.put("jobId", job.toString());
        kit.put("name", "Client round");
        kit.put("interviewType", "VIDEO");
        kit.put("focusAreas", List.of(Map.of(
                "key", "fit", "name", "Team fit", "questions", List.of("How do you handle on-call?"),
                "rubric", Map.of("1", "None", "2", "Some", "3", "Solid", "4", "Strong"))));
        String kitId = read(as(RECRUITER, tenant, post("/api/v1/interview-kits"), kit)).get("id").asText();
        String app = read(as(RECRUITER, tenant, post("/api/v1/applications"),
                new CreateApplicationRequest(job, UUID.randomUUID(), null, null))).get("id").asText();
        Map<String, Object> req = new LinkedHashMap<>();
        req.put("applicationId", app);
        req.put("type", "VIDEO");
        req.put("scheduledStart", start.toString());
        req.put("scheduledEnd", start.plus(45, ChronoUnit.MINUTES).toString());
        req.put("kitId", kitId);
        String interview = read(as(RECRUITER, tenant, post("/api/v1/interviews"), req)).get("id").asText();
        as(RECRUITER, tenant, put("/api/v1/interviews/{id}/panel", interview), Map.of("userIds", List.of(ANA)));
        return new Setup(tenant, app, interview);
    }

    private static Map<String, Object> card(String token) {
        Map<String, Object> c = new LinkedHashMap<>();
        c.put("token", token);
        c.put("scores", List.of(Map.of("area", "fit", "score", 4, "note", "Ran our on-call for a year")));
        c.put("recommendation", "HIRE");
        return c;
    }

    @Test
    void aClientInterviewerScoresThroughTheirLinkAndShowsInTheDebrief() throws Exception {
        Setup s = setup(Instant.now().minus(1, ChronoUnit.HOURS).truncatedTo(ChronoUnit.SECONDS));
        JsonNode invited = read(as(RECRUITER, s.tenant(), post("/api/v1/interviews/{id}/guests", s.interview()),
                        Map.of("name", "Dana Lee", "organization", "Acme Bank"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.guest.submitted").value(false)));
        String token = invited.get("token").asText();

        // Ana (panel) scored first; the guest must not see it.
        as(ANA, s.tenant(), post("/api/v1/interviews/{id}/feedback", s.interview()),
                Map.of("scores", List.of(Map.of("area", "fit", "score", 2, "note", "Vague on on-call"))))
                .andExpect(status().isCreated());

        guest("lookup", Map.of("token", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.guestName").value("Dana Lee"))
                .andExpect(jsonPath("$.kitName").value("Client round"))
                .andExpect(jsonPath("$.focusAreas[0].questions[0]").value("How do you handle on-call?"))
                .andExpect(jsonPath("$.canSubmit").value(true))
                .andExpect(jsonPath("$.scorecards").doesNotExist())
                .andExpect(jsonPath("$.applicationId").doesNotExist());

        guest("submit", card(token)).andExpect(status().isOk()).andExpect(jsonPath("$.submitted").value(true));
        guest("submit", card(token))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("SCORECARD_DUPLICATE"));

        as(RECRUITER, s.tenant(), get("/api/v1/interviews/debrief").param("applicationId", s.app()), null)
                .andExpect(jsonPath("$[0].guests[0].name").value("Dana Lee"))
                .andExpect(jsonPath("$[0].guests[0].submitted").value(true))
                .andExpect(jsonPath("$[0].areas[0].scores.length()").value(2))
                .andExpect(jsonPath("$[0].scorecards[1].interviewerUserId").doesNotExist())
                .andExpect(jsonPath("$[0].scorecards[1].guestLinkId").value(invited.get("guest").get("id").asText()));
        as(RECRUITER, s.tenant(), get("/api/v1/interviews/{id}/guests", s.interview()), null)
                .andExpect(jsonPath("$[0].submitted").value(true))
                .andExpect(jsonPath("$[0].token").doesNotExist());
    }

    @Test
    void notBeforeTheInterviewAndNotAfterRevoking() throws Exception {
        Setup s = setup(Instant.now().plus(5, ChronoUnit.HOURS).truncatedTo(ChronoUnit.SECONDS));
        JsonNode invited = read(as(RECRUITER, s.tenant(), post("/api/v1/interviews/{id}/guests", s.interview()),
                Map.of("name", "Sam")));
        String token = invited.get("token").asText();
        guest("lookup", Map.of("token", token)).andExpect(jsonPath("$.canSubmit").value(false));
        guest("submit", card(token))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("GUEST_LINK_CLOSED"));

        as(RECRUITER, s.tenant(), post("/api/v1/interviews/{id}/guests/{g}/revoke", s.interview(),
                        invited.get("guest").get("id").asText()), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.revokedAt").exists());
        guest("lookup", Map.of("token", token)).andExpect(jsonPath("$.canSubmit").value(false));

        as(RECRUITER, s.tenant(), post("/api/v1/interviews/{id}/guests", s.interview()), Map.of("name", " "))
                .andExpect(status().isBadRequest());
    }

    @Test
    void guestLinksAreSecretAndTenantScoped() throws Exception {
        Setup s = setup(Instant.now().minus(1, ChronoUnit.HOURS).truncatedTo(ChronoUnit.SECONDS));
        guest("lookup", Map.of("token", "nope"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("GUEST_LINK_NOT_FOUND"));
        mvc.perform(post("/internal/v1/interview-guests/lookup")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"x\"}"))
                .andExpect(status().isUnauthorized());
        UUID other = UUID.randomUUID();
        as(RECRUITER, other, post("/api/v1/interviews/{id}/guests", s.interview()), Map.of("name", "Eve"))
                .andExpect(status().isNotFound());
        as(RECRUITER, other, get("/api/v1/interviews/{id}/guests", s.interview()), null)
                .andExpect(status().isNotFound());
    }
}
