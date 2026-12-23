package com.jobocate.application.api;

import static org.assertj.core.api.Assertions.assertThat;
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

/**
 * IATS-271: a shortlist token from firm A reaches nothing of firm B, even when a link row in A is
 * made to point at B's submittals; and B cannot record reminders on, or read the responsiveness of,
 * A's links.
 */
@AutoConfigureMockMvc
class ShortlistCrossTenantTest extends IntegrationTestBase {

    private static final String TENANT = TenantIdentityFilter.DEV_TENANT_HEADER;
    private static final String USER = "33333333-3333-3333-3333-333333333301";
    private static final String INTERNAL = "Bearer jobocate-internal-dev-token";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate db;

    private MockHttpServletRequestBuilder as(MockHttpServletRequestBuilder req, UUID tenant) {
        return req.header(TENANT, tenant.toString()).header("X-Jobocate-User-Id", USER);
    }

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

    private String[] link(UUID tenant, UUID job, UUID client, String sub) throws Exception {
        var res = json.readTree(mvc.perform(as(post("/api/v1/submittals/shortlists"), tenant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"jobId\":\"" + job + "\",\"clientId\":\"" + client + "\",\"contactName\":\"Dana\","
                                + "\"items\":[{\"submittalId\":\"" + sub + "\",\"displayName\":\"Sam L.\"}]}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
        return new String[] {res.get("id").asText(), res.get("token").asText()};
    }

    private ResultActions respond(String token, String sub, String decision) throws Exception {
        return mvc.perform(post("/internal/v1/shortlists/respond").header("Authorization", INTERNAL)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"token\":\"" + token + "\",\"submittalId\":\"" + sub + "\",\"decision\":\"" + decision
                        + "\"" + ("INTERVIEW".equals(decision) ? ",\"availability\":\"Tuesday\"" : "") + "}"));
    }

    private ResultActions lookup(String token) throws Exception {
        return mvc.perform(post("/internal/v1/shortlists/lookup").header("Authorization", INTERNAL)
                .contentType(MediaType.APPLICATION_JSON).content("{\"token\":\"" + token + "\"}"));
    }

    @Test
    void aTokenFromOneFirmNeitherSeesNorAnswersAnotherFirmsSubmittals() throws Exception {
        UUID a = UUID.randomUUID();
        UUID b = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        String mine = sentToClient(a, job, client);
        String theirs = sentToClient(b, job, client);
        String[] link = link(a, job, client, mine);

        // The attack: item rows on A's link that point at B's submittal, tagged with either firm.
        db.update("INSERT INTO client_shortlist_items (link_id, submittal_id, tenant_id, position, display_name) VALUES (?::uuid, ?::uuid, ?, 1, 'Tagged A')",
                link[0], theirs, a);
        String other = sentToClient(b, job, client);
        db.update("INSERT INTO client_shortlist_items (link_id, submittal_id, tenant_id, position, display_name) VALUES (?::uuid, ?::uuid, ?, 2, 'Tagged B')",
                link[0], other, b);

        lookup(link[1]).andExpect(status().isOk())
                .andExpect(jsonPath("$.people.length()").value(1))
                .andExpect(jsonPath("$.people[0].submittalId").value(mine));
        respond(link[1], theirs, "INTERVIEW").andExpect(status().isNotFound());
        respond(link[1], other, "PASS").andExpect(status().isNotFound());

        String status = db.queryForObject("SELECT status FROM submittals WHERE id = ?::uuid", String.class, theirs);
        assertThat(status).isEqualTo("CLIENT_REVIEWING");
        assertThat(db.queryForObject("SELECT client_availability FROM submittals WHERE id = ?::uuid", String.class, theirs)).isNull();
        assertThat(db.queryForObject("SELECT count(*) FROM next_steps WHERE tenant_id = ?", Long.class, b)).isZero();
        assertThat(db.queryForObject("SELECT count(*) FROM ai_artifacts WHERE tenant_id = ? AND kind = 'CANDIDATE_UPDATE'", Long.class, b)).isZero();

        // A's own answer still works, and lands only in A.
        respond(link[1], mine, "INTERVIEW").andExpect(status().isOk());
        assertThat(db.queryForObject("SELECT count(*) FROM next_steps WHERE tenant_id = ?", Long.class, a)).isEqualTo(1);
        // The recruiter's list in A counts only A's people.
        mvc.perform(as(get("/api/v1/submittals/shortlists"), a)).andExpect(jsonPath("$[0].people").value(1));
    }

    @Test
    void aLinkCannotBeMadeForAnotherFirmsClient() throws Exception {
        UUID a = UUID.randomUUID();
        UUID b = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        com.jobocate.application.TestClientSettings.display(a, client,
                com.jobocate.application.application.ClientSettings.NameDisplay.INITIALS);
        // Firm B submits its own person against A's client id and tries to share them.
        String theirs = sentToClient(b, job, client);
        mvc.perform(as(post("/api/v1/submittals/shortlists"), b)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"jobId\":\"" + job + "\",\"clientId\":\"" + client + "\",\"contactName\":\"Dana\","
                                + "\"items\":[{\"submittalId\":\"" + theirs + "\",\"displayName\":\"Sam L.\"}]}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("CLIENT_NOT_FOUND"));
        assertThat(db.queryForObject("SELECT count(*) FROM client_shortlist_links WHERE tenant_id = ?", Long.class, b)).isZero();
    }

    @Test
    void anotherFirmCannotRecordAReminderOrReadHowQuicklyTheClientAnswers() throws Exception {
        UUID a = UUID.randomUUID();
        UUID b = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        String[] link = link(a, job, client, sentToClient(a, job, client));
        respond(link[1], db.queryForObject("SELECT submittal_id::text FROM client_shortlist_items WHERE link_id = ?::uuid",
                String.class, link[0]), "PASS").andExpect(status().isOk());

        mvc.perform(as(post("/api/v1/submittals/shortlists/{id}/reminded", link[0]), b)).andExpect(status().isNotFound());
        assertThat(db.queryForObject("SELECT last_reminded_at FROM client_shortlist_links WHERE id = ?::uuid",
                java.sql.Timestamp.class, link[0])).isNull();

        mvc.perform(as(get("/api/v1/clients/{id}/responsiveness", client), a)).andExpect(jsonPath("$.links").value(1));
        mvc.perform(as(get("/api/v1/clients/{id}/responsiveness", client), b))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.links").value(0));
        // A candidate has no business here.
        mvc.perform(get("/api/v1/clients/{id}/responsiveness", client).header(TENANT, a.toString())
                        .header(TenantIdentityFilter.DEV_ROLES_HEADER, "CANDIDATE"))
                .andExpect(status().isForbidden());
    }
}
