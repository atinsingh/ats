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
                .andExpect(jsonPath("$.people[0].canAnswer").value(false));
        // Once answered, the link cannot change it again: no "Pass" after "Interview" (or after an offer).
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
}
