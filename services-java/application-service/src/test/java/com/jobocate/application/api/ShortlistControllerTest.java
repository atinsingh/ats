package com.jobocate.application.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.IntegrationTestBase;
import com.jobocate.application.api.ApplicationController.CreateApplicationRequest;
import com.jobocate.platform.security.TenantIdentityFilter;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** IATS-239: a client answers Interview or Pass through a private shortlist link. */
@AutoConfigureMockMvc
class ShortlistControllerTest extends IntegrationTestBase {

    private static final String TENANT = TenantIdentityFilter.DEV_TENANT_HEADER;
    private static final String USER = "33333333-3333-3333-3333-333333333301";
    private static final String INTERNAL = "Bearer jobocate-internal-dev-token";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate db;

    private MockHttpServletRequestBuilder as(MockHttpServletRequestBuilder req, UUID tenant) {
        return req.header(TENANT, tenant.toString()).header("X-Jobocate-User-Id", USER);
    }

    /** An application for the job, submitted to the client and approved, so it is with the client. */
    private String sentToClient(UUID tenant, UUID job, UUID client) throws Exception {
        String app = json.readTree(mvc.perform(as(post("/api/v1/applications"), tenant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(new CreateApplicationRequest(job, UUID.randomUUID(), null, null))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).get("id").asText();
        String sub = json.readTree(mvc.perform(as(post("/api/v1/submittals"), tenant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"applicationId\":\"" + app + "\",\"clientId\":\"" + client + "\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).get("id").asText();
        mvc.perform(as(post("/api/v1/submittals/{id}/approve", sub), tenant)).andExpect(status().isOk());
        return sub;
    }

    @Test
    void aClientAnswersThroughTheLinkAndTheRecruiterSeesWhenTheyGoQuiet() throws Exception {
        UUID t = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        String a = sentToClient(t, job, client);
        String b = sentToClient(t, job, client);
        String elsewhere = sentToClient(t, job, UUID.randomUUID());

        // Only people sent to this client for this order can be shared.
        mvc.perform(as(post("/api/v1/submittals/shortlists"), t).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"jobId\":\"" + job + "\",\"clientId\":\"" + client + "\",\"contactName\":\"Dana\","
                                + "\"items\":[{\"submittalId\":\"" + elsewhere + "\",\"displayName\":\"X\"}]}"))
                .andExpect(status().isBadRequest());

        String created = mvc.perform(as(post("/api/v1/submittals/shortlists"), t).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"jobId\":\"" + job + "\",\"clientId\":\"" + client + "\",\"contactName\":\"Dana\","
                                + "\"items\":[{\"submittalId\":\"" + a + "\",\"displayName\":\"Priya S.\",\"summary\":\"8 years Java\"},"
                                + "{\"submittalId\":\"" + b + "\",\"displayName\":\"Sam L.\"}]}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String token = json.readTree(created).get("token").asText();
        String linkId = json.readTree(created).get("id").asText();

        mvc.perform(post("/internal/v1/shortlists/lookup").header("Authorization", INTERNAL)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"token\":\"" + token + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.contactName").value("Dana"))
                .andExpect(jsonPath("$.people.length()").value(2))
                .andExpect(jsonPath("$.people[0].name").value("Priya S."))
                .andExpect(jsonPath("$.people[0].status").value("WAITING"))
                .andExpect(jsonPath("$.people[0].canAnswer").value(true));
        mvc.perform(post("/internal/v1/shortlists/lookup").header("Authorization", INTERNAL)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"token\":\"wrong\"}"))
                .andExpect(status().isNotFound());

        mvc.perform(post("/internal/v1/shortlists/respond").header("Authorization", INTERNAL)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + token + "\",\"submittalId\":\"" + a + "\",\"decision\":\"INTERVIEW\",\"note\":\"Tuesday works\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.people[0].status").value("INTERVIEW"))
                .andExpect(jsonPath("$.people[0].canAnswer").value(true));
        // Once the recruiter has acted, the link cannot change it again: no "Pass" after "Interview"
        // (or after an offer).
        mvc.perform(as(post("/api/v1/submittals/{id}/client-update", a), t).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"note\":\"Called Dana. Tuesday works\"}"))
                .andExpect(status().isOk());
        mvc.perform(post("/internal/v1/shortlists/respond").header("Authorization", INTERNAL)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + token + "\",\"submittalId\":\"" + a + "\",\"decision\":\"PASS\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("SUBMITTAL_INVALID_STATE"));
        // A submittal not on this link cannot be answered through it.
        mvc.perform(post("/internal/v1/shortlists/respond").header("Authorization", INTERNAL)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + token + "\",\"submittalId\":\"" + elsewhere + "\",\"decision\":\"PASS\"}"))
                .andExpect(status().isNotFound());

        mvc.perform(as(get("/api/v1/submittals/{id}", a), t))
                .andExpect(jsonPath("$.status").value("INTERVIEW"))
                .andExpect(jsonPath("$.latestNote").value(org.hamcrest.Matchers.containsString("Tuesday works")));

        // Four days without an answer while Sam still waits: the recruiter sees it has gone quiet.
        db.update("UPDATE client_shortlist_links SET last_response_at = now() - interval '4 days' WHERE id = ?::uuid", linkId);
        mvc.perform(as(get("/api/v1/submittals/shortlists").param("jobId", job.toString()), t))
                .andExpect(jsonPath("$[0].waiting").value(1))
                .andExpect(jsonPath("$[0].quiet").value(true));
        mvc.perform(as(get("/api/v1/submittals/shortlists"), UUID.randomUUID()))
                .andExpect(jsonPath("$.length()").value(0));

        mvc.perform(as(post("/api/v1/submittals/shortlists/{id}/revoke", linkId), t)).andExpect(status().isNoContent());
        mvc.perform(post("/internal/v1/shortlists/respond").header("Authorization", INTERNAL)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + token + "\",\"submittalId\":\"" + b + "\",\"decision\":\"PASS\"}"))
                .andExpect(status().isConflict());
    }

    private String link(UUID tenant, UUID job, UUID client, String submittal) throws Exception {
        return json.readTree(mvc.perform(as(post("/api/v1/submittals/shortlists"), tenant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"jobId\":\"" + job + "\",\"clientId\":\"" + client + "\",\"contactName\":\"Dana\","
                                + "\"items\":[{\"submittalId\":\"" + submittal + "\",\"displayName\":\"Sam L.\",\"summary\":\"8 years Java\"}]}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).get("token").asText();
    }

    private ResultActions respond(String token, String submittal, String decision, String note) throws Exception {
        return mvc.perform(post("/internal/v1/shortlists/respond").header("Authorization", INTERNAL)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"token\":\"" + token + "\",\"submittalId\":\"" + submittal + "\",\"decision\":\"" + decision
                        + "\",\"note\":\"" + note + "\"}"));
    }

    private ResultActions pass(String token, String submittal, String reason, String note) throws Exception {
        return mvc.perform(post("/internal/v1/shortlists/respond").header("Authorization", INTERNAL)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"token\":\"" + token + "\",\"submittalId\":\"" + submittal + "\",\"decision\":\"PASS\",\"reason\":\""
                        + reason + "\",\"note\":\"" + note + "\"}"));
    }

    private ResultActions read(UUID tenant, String submittal) throws Exception {
        return mvc.perform(as(get("/api/v1/submittals/{id}", submittal), tenant)).andExpect(status().isOk());
    }

    @Test
    void aClientMaySayWhyTheyPassedAndNeverReadsTheStoredReason() throws Exception {
        UUID t = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        String pay = sentToClient(t, job, client);
        String skipped = sentToClient(t, job, client);
        String fit = sentToClient(t, job, client);
        String pace = sentToClient(t, job, client);

        pass(link(t, job, client, pay), pay, "PAY", "").andExpect(status().isOk())
                .andExpect(jsonPath("$.people[0].status").value("PASSED"))
                .andExpect(jsonPath("$.people[0].passReason").doesNotExist());
        read(t, pay).andExpect(jsonPath("$.passReason").value("PAY"));

        respond(link(t, job, client, skipped), skipped, "PASS", "").andExpect(status().isOk());
        read(t, skipped).andExpect(jsonPath("$.passReason").value("NOT_SAID"));

        // "Fit" alone tells the firm nothing to act on, so it counts as no reason.
        pass(link(t, job, client, fit), fit, "FIT", "").andExpect(status().isOk());
        read(t, fit).andExpect(jsonPath("$.passReason").value("NOT_SAID"))
                .andExpect(jsonPath("$.latestNote").value(org.hamcrest.Matchers.containsString("fit, without saying what")));
        pass(link(t, job, client, pace), pace, "FIT", "Needs a faster pace").andExpect(status().isOk());
        read(t, pace).andExpect(jsonPath("$.passReason").value("FIT"));
    }

    @Test
    void onlyTheLinkThatAnsweredCanChangeTheAnswerAndNotAfterAnyOtherUpdate() throws Exception {
        UUID t = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        String sub = sentToClient(t, job, client);
        String token = link(t, job, client, sub);
        String colleague = link(t, job, client, sub);

        respond(token, sub, "INTERVIEW", "").andExpect(status().isOk());
        respond(colleague, sub, "PASS", "").andExpect(status().isConflict());

        // A synced update has no user, so "no user" must not read as "the firm has not touched it".
        mvc.perform(post("/api/v1/submittals/{id}/client-update", sub)
                        .header(TenantIdentityFilter.DEV_TENANT_HEADER, t.toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"INTERVIEW\",\"note\":\"Updated in Bullhorn\"}"))
                .andExpect(status().isOk());
        respond(token, sub, "PASS", "").andExpect(status().isConflict());
        read(t, sub).andExpect(jsonPath("$.status").value("INTERVIEW"));
    }

    @Test
    void changingAPassToAnInterviewClearsTheReason() throws Exception {
        UUID t = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        String sub = sentToClient(t, job, client);
        String token = link(t, job, client, sub);
        pass(token, sub, "SKILLS", "").andExpect(status().isOk());
        respond(token, sub, "INTERVIEW", "").andExpect(status().isOk());
        read(t, sub).andExpect(jsonPath("$.passReason").doesNotExist());
    }

    private ResultActions answer(UUID tenant, String submittal, String text) throws Exception {
        return mvc.perform(as(post("/api/v1/submittals/shortlists/answers"), tenant).contentType(MediaType.APPLICATION_JSON)
                .content("{\"submittalId\":\"" + submittal + "\",\"answer\":\"" + text + "\"}"));
    }

    @Test
    void aClientAsksForMoreInfoAndReadsTheAnswerOnTheSameLink() throws Exception {
        UUID t = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        String sub = sentToClient(t, job, client);
        answer(t, sub, "No link yet").andExpect(status().isConflict());
        String token = link(t, job, client, sub);

        respond(token, sub, "MORE_INFO", "").andExpect(status().isBadRequest());
        respond(token, sub, "PASS", "x".repeat(201)).andExpect(status().isBadRequest());
        respond(token, sub, "MORE_INFO", "What rate?").andExpect(status().isOk())
                .andExpect(jsonPath("$.people[0].status").value("ASKED"))
                .andExpect(jsonPath("$.people[0].canAnswer").value(true));
        mvc.perform(as(get("/api/v1/submittals/{id}", sub), t))
                .andExpect(jsonPath("$.status").value("CLIENT_REVIEWING"))
                .andExpect(jsonPath("$.latestNote").value("Needs more info (via shortlist link, Dana): What rate?"));

        answer(UUID.randomUUID(), sub, "From another firm").andExpect(status().isConflict());
        answer(t, sub, "y".repeat(500)).andExpect(status().isBadRequest());
        answer(t, sub, "$95 an hour").andExpect(status().isNoContent());
        mvc.perform(post("/internal/v1/shortlists/lookup").header("Authorization", INTERNAL)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"token\":\"" + token + "\"}"))
                .andExpect(jsonPath("$.people[0].status").value("WAITING"))
                .andExpect(jsonPath("$.people[0].summary").value("8 years Java\n$95 an hour"));
    }

    @Test
    void aMisTapCanBeChangedForHalfAnHourUnlessTheFirmHasActed() throws Exception {
        UUID t = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        String sub = sentToClient(t, job, client);
        String token = link(t, job, client, sub);

        respond(token, sub, "PASS", "").andExpect(status().isOk());
        respond(token, sub, "INTERVIEW", "Sorry, wrong button").andExpect(status().isOk())
                .andExpect(jsonPath("$.people[0].status").value("INTERVIEW"));

        db.update("UPDATE submittals SET last_client_activity_at = now() - interval '31 minutes' WHERE id = ?::uuid", sub);
        respond(token, sub, "PASS", "").andExpect(status().isConflict());

        // Back inside the window, but the person has moved on with the firm.
        db.update("UPDATE submittals SET last_client_activity_at = now() WHERE id = ?::uuid", sub);
        db.update("UPDATE applications SET status = 'INTERVIEW_SCHEDULED' WHERE id = (SELECT application_id FROM submittals WHERE id = ?::uuid)", sub);
        respond(token, sub, "PASS", "").andExpect(status().isConflict());
    }
}
