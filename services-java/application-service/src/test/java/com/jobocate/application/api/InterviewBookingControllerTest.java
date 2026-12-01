package com.jobocate.application.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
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

@AutoConfigureMockMvc
class InterviewBookingControllerTest extends IntegrationTestBase {

    private static final String TOKEN = "jobocate-internal-dev-token";
    private static final String RECRUITER = "55555555-5555-5555-5555-555555555501";
    private static final String ANA = "55555555-5555-5555-5555-555555555502";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;

    private ResultActions recruiter(UUID tenant, org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder b, Object body)
            throws Exception {
        b.header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                .header(TenantIdentityFilter.DEV_USER_HEADER, RECRUITER);
        if (body != null) b.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(body));
        return mvc.perform(b);
    }

    private ResultActions candidate(String path, Object body) throws Exception {
        return mvc.perform(
                post("/internal/v1/interview-bookings/" + path)
                        .header("Authorization", "Bearer " + TOKEN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(body)));
    }

    private JsonNode read(ResultActions r) throws Exception {
        return json.readTree(r.andReturn().getResponse().getContentAsString());
    }

    private String application(UUID tenant) throws Exception {
        return read(recruiter(tenant, post("/api/v1/applications"),
                        new CreateApplicationRequest(UUID.randomUUID(), UUID.randomUUID(), null, null)))
                .get("id").asText();
    }

    private static Instant inHours(long h) {
        return Instant.now().plus(h, ChronoUnit.HOURS).truncatedTo(ChronoUnit.MINUTES);
    }

    private Map<String, Object> offer(String app, List<Instant> slots) {
        Map<String, Object> req = new LinkedHashMap<>();
        req.put("applicationId", app);
        req.put("type", "VIDEO");
        req.put("durationMinutes", 30);
        req.put("panelUserIds", List.of(ANA));
        req.put("slots", slots.stream().map(Instant::toString).toList());
        return req;
    }

    @Test
    void candidateBooksReschedulesAndTheRecruiterSeesIt() throws Exception {
        UUID tenant = UUID.randomUUID();
        String app = application(tenant);
        Instant a = inHours(48), b = inHours(72), c = inHours(96);
        JsonNode offered =
                read(recruiter(tenant, post("/api/v1/interview-bookings"), offer(app, List.of(b, a, c)))
                        .andExpect(status().isCreated())
                        .andExpect(jsonPath("$.link.status").value("OPEN"))
                        .andExpect(jsonPath("$.link.openSlots.length()").value(3)));
        String token = offered.get("token").asText();
        String linkId = offered.get("link").get("id").asText();

        candidate("lookup", Map.of("token", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.openSlots[0]").value(a.toString()))
                .andExpect(jsonPath("$.durationMinutes").value(30))
                .andExpect(jsonPath("$.applicationId").doesNotExist())
                .andExpect(jsonPath("$.tenantId").doesNotExist());

        candidate("book", Map.of("token", token, "start", inHours(50).toString()))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("BOOKING_SLOT_UNAVAILABLE"));
        candidate("book", Map.of("token", token, "start", a.toString(), "timeZone", "Nowhere/Land"))
                .andExpect(status().isBadRequest());
        candidate("book", Map.of("token", token, "start", a.toString(), "timeZone", "America/Toronto"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("BOOKED"))
                .andExpect(jsonPath("$.bookedStart").value(a.toString()))
                .andExpect(jsonPath("$.canChange").value(true))
                .andExpect(jsonPath("$.openSlots.length()").value(2));

        JsonNode first = read(recruiter(tenant, get("/api/v1/interviews").param("applicationId", app), null));
        String firstInterview = first.get(0).get("id").asText();
        recruiter(tenant, get("/api/v1/interviews/{id}/panel", firstInterview), null)
                .andExpect(jsonPath("$.interviewers[0].userId").value(ANA));

        // Moving to another time cancels the first interview and books the new one.
        candidate("book", Map.of("token", token, "start", c.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bookedStart").value(c.toString()));
        recruiter(tenant, get("/api/v1/interviews").param("applicationId", app), null)
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].status").value("CANCELLED"))
                .andExpect(jsonPath("$[1].status").value("SCHEDULED"));

        recruiter(tenant, get("/api/v1/interview-bookings").param("applicationId", app), null)
                .andExpect(jsonPath("$[0].id").value(linkId))
                .andExpect(jsonPath("$[0].status").value("BOOKED"))
                .andExpect(jsonPath("$[0].candidateTimeZone").value("America/Toronto"))
                .andExpect(jsonPath("$[0].bookedStart").value(c.toString()));
        // The application's stage does not move.
        recruiter(tenant, get("/api/v1/applications/{id}", app), null)
                .andExpect(jsonPath("$.status").value("APPLIED"));
    }

    @Test
    void noChangesWithin12HoursAndDecliningCancels() throws Exception {
        UUID tenant = UUID.randomUUID();
        String app = application(tenant);
        Instant soon = inHours(4);
        String token =
                read(recruiter(tenant, post("/api/v1/interview-bookings"), offer(app, List.of(soon, inHours(30)))))
                        .get("token").asText();
        candidate("book", Map.of("token", token, "start", soon.toString()))
                .andExpect(jsonPath("$.canChange").value(false))
                .andExpect(jsonPath("$.openSlots.length()").value(0));
        candidate("book", Map.of("token", token, "start", inHours(30).toString()))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("BOOKING_LINK_CLOSED"));

        candidate("decline", Map.of("token", token, "reason", "Took another role"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("DECLINED"));
        recruiter(tenant, get("/api/v1/interviews").param("applicationId", app), null)
                .andExpect(jsonPath("$[0].status").value("CANCELLED"))
                .andExpect(jsonPath("$[0].cancellationReason").value("Candidate declined: Took another role"));
        candidate("book", Map.of("token", token, "start", inHours(30).toString()))
                .andExpect(status().isConflict());
    }

    @Test
    void recruiterWithdrawsAndBadOffersAreRefused() throws Exception {
        UUID tenant = UUID.randomUUID();
        String app = application(tenant);
        recruiter(tenant, post("/api/v1/interview-bookings"), offer(app, List.of(inHours(1))))
                .andExpect(status().isBadRequest()); // under 2 hours' notice
        recruiter(tenant, post("/api/v1/interview-bookings"), offer(app, List.of()))
                .andExpect(status().isBadRequest());
        recruiter(tenant, post("/api/v1/interview-bookings"), offer(app, List.of(inHours(24 * 70))))
                .andExpect(status().isBadRequest());

        JsonNode offered = read(recruiter(tenant, post("/api/v1/interview-bookings"), offer(app, List.of(inHours(24)))));
        String token = offered.get("token").asText();
        recruiter(tenant, post("/api/v1/interview-bookings/{id}/withdraw", offered.get("link").get("id").asText()), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("WITHDRAWN"));
        candidate("lookup", Map.of("token", token))
                .andExpect(jsonPath("$.status").value("WITHDRAWN"))
                .andExpect(jsonPath("$.openSlots.length()").value(0));
        candidate("book", Map.of("token", token, "start", inHours(24).toString()))
                .andExpect(status().isConflict());
    }

    @Test
    void tokensAreSecretAndLinksAreTenantScoped() throws Exception {
        UUID tenant = UUID.randomUUID();
        String app = application(tenant);
        JsonNode offered = read(recruiter(tenant, post("/api/v1/interview-bookings"), offer(app, List.of(inHours(24)))));
        // The token is not repeated in listings.
        recruiter(tenant, get("/api/v1/interview-bookings").param("applicationId", app), null)
                .andExpect(jsonPath("$[0].token").doesNotExist());
        candidate("lookup", Map.of("token", "not-a-real-token"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("BOOKING_LINK_NOT_FOUND"));
        // The candidate endpoints need the internal token.
        mvc.perform(post("/internal/v1/interview-bookings/lookup")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("token", offered.get("token").asText()))))
                .andExpect(status().isUnauthorized());

        UUID other = UUID.randomUUID();
        recruiter(other, get("/api/v1/interview-bookings").param("applicationId", app), null)
                .andExpect(jsonPath("$.length()").value(0));
        recruiter(other, post("/api/v1/interview-bookings/{id}/withdraw", offered.get("link").get("id").asText()), null)
                .andExpect(status().isNotFound());
        recruiter(other, post("/api/v1/interview-bookings"), offer(app, List.of(inHours(24))))
                .andExpect(status().isNotFound());
    }
}
