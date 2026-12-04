package com.jobocate.application.integration.m365;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.IntegrationTestBase;
import com.jobocate.platform.security.TenantIdentityFilter;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** IATS-249: a recruiter connects their own Microsoft 365 mailbox, sends approved drafts, reads free/busy. */
@AutoConfigureMockMvc
class M365Test extends IntegrationTestBase {

    static final M365StandIn MS;

    static {
        try {
            MS = new M365StandIn();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    @DynamicPropertySource
    static void m365(DynamicPropertyRegistry r) {
        r.add("jobocate.m365.enabled", () -> "true");
        r.add("jobocate.m365.client-id", () -> M365StandIn.CLIENT_ID);
        r.add("jobocate.m365.client-secret", () -> M365StandIn.CLIENT_SECRET);
        r.add("jobocate.m365.redirect-uri", () -> "http://localhost:3000/recruiter/settings/m365");
        r.add("jobocate.m365.authority-url", MS::base);
        r.add("jobocate.m365.graph-url", () -> MS.base() + "/v1.0");
        r.add("jobocate.m365.token-key", () -> Base64.getEncoder().encodeToString(new byte[32]));
    }

    @AfterAll
    static void stop() {
        MS.close();
    }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate jdbc;

    private MockHttpServletRequestBuilder as(MockHttpServletRequestBuilder req, UUID tenant, UUID user) {
        return req.header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                .header(TenantIdentityFilter.DEV_USER_HEADER, user.toString())
                .header(TenantIdentityFilter.DEV_ROLES_HEADER, "RECRUITER");
    }

    private String stateFromConnect(UUID tenant, UUID user) throws Exception {
        String url = json.readTree(mvc.perform(as(post("/api/v1/m365/connect"), tenant, user))
                        .andExpect(status().isOk())
                        .andReturn().getResponse().getContentAsString())
                .get("url").asText();
        assertThat(url).startsWith(MS.base() + "/organizations/oauth2/v2.0/authorize?client_id=" + M365StandIn.CLIENT_ID);
        assertThat(url).contains("Mail.Send").contains("Calendars.Read").contains("offline_access");
        for (String kv : URI.create(url).getRawQuery().split("&")) {
            if (kv.startsWith("state=")) return URLDecoder.decode(kv.substring(6), StandardCharsets.UTF_8);
        }
        throw new AssertionError("no state");
    }

    private ResultActions complete(UUID tenant, UUID user, String state) throws Exception {
        return mvc.perform(as(post("/api/v1/m365/connect/complete"), tenant, user)
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(java.util.Map.of("code", MS.issueCode(), "state", state))));
    }

    private void connect(UUID tenant, UUID user) throws Exception {
        complete(tenant, user, stateFromConnect(tenant, user))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.connected").value(true))
                .andExpect(jsonPath("$.mailbox").value(M365StandIn.MAILBOX));
    }

    private UUID artifact(UUID tenant, String kind, String status) {
        return artifact(tenant, kind, status, "APPROVED".equals(status) ? UUID.randomUUID() : null);
    }

    private UUID artifact(UUID tenant, String kind, String status, UUID approvedBy) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO ai_artifacts (id, tenant_id, kind, subject_entity_type, subject_entity_id, prompt_version,"
                        + " model_version, output_text, status, approved_by_user_id)"
                        + " VALUES (?, ?, ?, 'CANDIDATE_PROFILE', ?, 'v1', 'stub', ?, ?, ?)",
                id, tenant, kind, UUID.randomUUID(), "Hi Sam,\n\nA quick weekly update.\n\nThanks", status, approvedBy);
        return id;
    }

    private ResultActions send(UUID tenant, UUID user, UUID artifact) throws Exception {
        return mvc.perform(as(post("/api/v1/m365/send"), tenant, user)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"artifactId\":\"" + artifact + "\",\"to\":\"sam@example.com\",\"subject\":\"Your application\"}"));
    }

    @Test
    void connectsSendsApprovedMailOnceAndReadsFreeBusy() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID user = UUID.randomUUID();
        mvc.perform(as(get("/api/v1/m365"), tenant, user))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.available").value(true))
                .andExpect(jsonPath("$.connected").value(false));
        connect(tenant, user);

        // The refresh token is stored encrypted, never in clear.
        String stored = jdbc.queryForObject(
                "SELECT refresh_token_enc FROM m365_connections WHERE tenant_id = ? AND user_id = ?", String.class, tenant, user);
        assertThat(stored).doesNotContain("refresh-");

        int before = MS.sent.size();
        UUID approved = artifact(tenant, "CANDIDATE_UPDATE", "APPROVED");
        send(tenant, user, approved).andExpect(status().isAccepted());
        assertThat(MS.sent).hasSize(before + 1);
        JsonNode mail = MS.sent.get(MS.sent.size() - 1).get("message");
        assertThat(mail.get("subject").asText()).isEqualTo("Your application");
        assertThat(mail.at("/toRecipients/0/emailAddress/address").asText()).isEqualTo("sam@example.com");
        assertThat(mail.at("/body/content").asText()).contains("weekly update");

        mvc.perform(as(get("/api/v1/m365/sent").param("artifactId", approved.toString()), tenant, user))
                .andExpect(jsonPath("$[0]").value(approved.toString()));
        // Once only.
        send(tenant, user, approved)
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("M365_ALREADY_SENT"));
        // Never a draft nobody approved, and never a recruiter-only kind.
        send(tenant, user, artifact(tenant, "CANDIDATE_UPDATE", "READY_FOR_REVIEW"))
                .andExpect(jsonPath("$.error.code").value("M365_NOT_SENDABLE"));
        send(tenant, user, artifact(tenant, "CALL_NOTE", "APPROVED"))
                .andExpect(jsonPath("$.error.code").value("M365_NOT_SENDABLE"));
        // An "approved" email with no named person who approved it is not sendable either.
        send(tenant, user, artifact(tenant, "CANDIDATE_UPDATE", "APPROVED", null))
                .andExpect(jsonPath("$.error.code").value("M365_NOT_SENDABLE"));
        assertThat(MS.sent).hasSize(before + 1);

        mvc.perform(as(post("/api/v1/m365/free-busy"), tenant, user)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"emails\":[\"hm@client.example\"],\"start\":\"2026-12-07T00:00:00Z\",\"end\":\"2026-12-08T00:00:00Z\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].email").value("hm@client.example"))
                .andExpect(jsonPath("$[0].start").value("2026-12-07T15:00:00Z"))
                .andExpect(jsonPath("$[0].status").value("busy"));
    }

    @Test
    void stateBelongsToOneRecruiterInOneFirm() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID user = UUID.randomUUID();
        String state = stateFromConnect(tenant, user);
        complete(tenant, UUID.randomUUID(), state).andExpect(jsonPath("$.error.code").value("M365_STATE_INVALID"));
        complete(UUID.randomUUID(), user, state).andExpect(jsonPath("$.error.code").value("M365_STATE_INVALID"));
        complete(tenant, user, state.substring(0, state.length() - 2) + "xx").andExpect(status().isBadRequest());

        // Another recruiter, and another firm, see no connection and cannot send through it.
        connect(tenant, user);
        UUID colleague = UUID.randomUUID();
        mvc.perform(as(get("/api/v1/m365"), tenant, colleague)).andExpect(jsonPath("$.connected").value(false));
        send(tenant, colleague, artifact(tenant, "CANDIDATE_UPDATE", "APPROVED"))
                .andExpect(jsonPath("$.error.code").value("M365_NOT_CONNECTED"));
        UUID other = UUID.randomUUID();
        send(other, user, artifact(tenant, "CANDIDATE_UPDATE", "APPROVED")).andExpect(status().is4xxClientError());
    }

    @Test
    void withdrawnConsentAsksToReconnect() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID user = UUID.randomUUID();
        connect(tenant, user);
        MS.revoked = true;
        try {
            send(tenant, user, artifact(tenant, "REJECTION_EMAIL", "APPROVED"))
                    .andExpect(status().isConflict())
                    .andExpect(jsonPath("$.error.code").value("M365_NOT_CONNECTED"));
            mvc.perform(as(get("/api/v1/m365"), tenant, user)).andExpect(jsonPath("$.connected").value(false));
        } finally {
            MS.revoked = false;
        }
        connect(tenant, user);
        mvc.perform(as(delete("/api/v1/m365/connection"), tenant, user)).andExpect(status().isNoContent());
        mvc.perform(as(get("/api/v1/m365"), tenant, user)).andExpect(jsonPath("$.connected").value(false));
    }
}
