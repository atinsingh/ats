package com.jobocate.candidate.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.candidate.IntegrationTestBase;
import com.jobocate.platform.security.TenantIdentityFilter;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * IATS-217: each sensitive action leaves exactly one audit event in the outbox, for the caller's
 * firm and actor, with no name, contact detail or resume text in it. Synthetic people only.
 */
@AutoConfigureMockMvc
class AuditRecordingTest extends IntegrationTestBase {

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate db;

    private static final UUID ACTOR = UUID.randomUUID();

    private static <T extends MockHttpServletRequestBuilder> T as(T req, UUID tenant, String role) {
        req.header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                .header(TenantIdentityFilter.DEV_USER_HEADER, ACTOR.toString())
                .header(TenantIdentityFilter.DEV_ROLES_HEADER, role);
        return req;
    }

    private UUID person(UUID tenant) throws Exception {
        MockMultipartFile file = new MockMultipartFile("resume", "Sam Lee.pdf", "application/pdf", "%PDF-1.4".getBytes());
        String res = mvc.perform(multipart("/api/v1/imports/candidates").file(file)
                        .header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                        .header(TenantIdentityFilter.DEV_ROLES_HEADER, "RECRUITER")
                        .param("fullName", "Sam Lee")
                        .param("email", "sam.lee@example.test"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return UUID.fromString(json.readTree(res).get("candidateProfileId").asText());
    }

    private UUID request(UUID tenant, UUID candidate, String kind) throws Exception {
        String body = """
                {"candidateProfileId":"%s","kind":"%s","requesterContact":"sam.lee@example.test","note":"Sam Lee asked"}
                """.formatted(candidate, kind);
        String res = mvc.perform(as(post("/api/v1/privacy/requests"), tenant, "RECRUITER")
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return UUID.fromString(json.readTree(res).get("id").asText());
    }

    private List<JsonNode> audits(UUID tenant, String action) throws Exception {
        List<String> rows = db.queryForList(
                "SELECT payload::text FROM candidate_event_outbox WHERE tenant_id = ? AND topic = 'jobocate.audit.events'"
                        + " AND event_type = ?",
                String.class, tenant, "audit." + action);
        List<JsonNode> out = new java.util.ArrayList<>();
        for (String r : rows) {
            assertThat(r).doesNotContain("Sam", "Lee", "@example.test", "asked");
            out.add(json.readTree(r));
        }
        return out;
    }

    @Test
    void privacyActionsAreAuditedOnceWithTheCallerAndNoPersonalDetails() throws Exception {
        UUID t = UUID.randomUUID();
        UUID c = person(t);
        UUID access = request(t, c, "ACCESS");
        mvc.perform(as(get("/api/v1/privacy/requests/{id}/export", access), t, "COMPLIANCE_ADMIN")).andExpect(status().isOk());
        UUID declined = request(t, c, "DELETION");
        mvc.perform(as(post("/api/v1/privacy/requests/{id}/decline", declined), t, "TENANT_ADMIN")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"reason\":\"Sam Lee could not be verified\"}"))
                .andExpect(status().isOk());
        UUID deletion = request(t, c, "DELETION");
        mvc.perform(as(post("/api/v1/privacy/requests/{id}/erase", deletion), t, "TENANT_ADMIN")).andExpect(status().isOk());

        assertThat(audits(t, "privacy.request_logged")).hasSize(3);
        assertThat(audits(t, "privacy.export")).hasSize(1);
        assertThat(audits(t, "privacy.decline")).hasSize(1);
        List<JsonNode> erase = audits(t, "privacy.erase");
        assertThat(erase).hasSize(1);
        JsonNode e = erase.getFirst();
        assertThat(e.get("tenant_id").asText()).isEqualTo(t.toString());
        assertThat(e.get("actor_user_id").asText()).isEqualTo(ACTOR.toString());
        assertThat(e.get("actor_role").asText()).isEqualTo("TENANT_ADMIN");
        assertThat(e.get("entity_id").asText()).isEqualTo(deletion.toString());
        assertThat(e.get("source").asText()).isEqualTo("candidate-service");
        assertThat(e.at("/metadata/candidate_id").asText()).isEqualTo(c.toString());
        assertThat(e.at("/metadata/files_deleted").asInt()).isEqualTo(1);
        // The record of the erasure survives the erasure itself.
        assertThat(e.get("event_id").asText()).isNotBlank();
    }

    @Test
    void retentionAndRankingTestRunsAreAudited() throws Exception {
        UUID t = UUID.randomUUID();
        UUID c = person(t);
        mvc.perform(as(put("/api/v1/privacy/retention"), t, "TENANT_ADMIN")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"retentionMonths\":24}"))
                .andExpect(status().isOk());
        mvc.perform(as(post("/api/v1/privacy/retention/hold"), t, "RECRUITER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"candidateProfileId\":\"" + c + "\",\"until\":\"2030-01-01T00:00:00Z\"}"))
                .andExpect(status().is2xxSuccessful());
        mvc.perform(as(post("/api/v1/privacy/retention/purge"), t, "TENANT_ADMIN")).andExpect(status().isOk());
        mvc.perform(as(post("/api/v1/fit/backtest"), t, "RECRUITER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"cases\":[{\"label\":\"Order 1\",\"requirements\":{\"required\":[\"java\"]},"
                                + "\"placedCandidateIds\":[\"" + c + "\"]}]}"))
                .andExpect(status().isOk());

        assertThat(audits(t, "retention.rule_changed").getFirst().at("/metadata/retention_months").asInt()).isEqualTo(24);
        assertThat(audits(t, "retention.hold").getFirst().at("/metadata/hold_until").asText()).startsWith("2030-01-01");
        assertThat(audits(t, "retention.purge").getFirst().at("/metadata/purged").asInt()).isZero();
        JsonNode run = audits(t, "ranking.backtest_run").getFirst();
        assertThat(run.at("/metadata/cases").asInt()).isEqualTo(1);
        assertThat(run.at("/metadata/k").asInt()).isEqualTo(10);
    }
}
