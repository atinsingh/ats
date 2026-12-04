package com.jobocate.candidate.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.candidate.IntegrationTestBase;
import com.jobocate.candidate.infrastructure.storage.InMemoryResumeStorage;
import com.jobocate.platform.security.TenantIdentityFilter;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** IATS-202: access and deletion requests are tenant-scoped, export everything, erase everything. */
@AutoConfigureMockMvc
class PrivacyControllerTest extends IntegrationTestBase {

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate db;
    @Autowired InMemoryResumeStorage storage;

    private static <T extends MockHttpServletRequestBuilder> T as(T req, UUID tenant, String role) {
        req.header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                .header(TenantIdentityFilter.DEV_ROLES_HEADER, role);
        return req;
    }

    /** Imports one person with a resume file and adds a consent record; returns {candidateId, resumeId}. */
    private UUID[] person(UUID tenant) throws Exception {
        MockMultipartFile file = new MockMultipartFile(
                "resume", "Sam Lee.pdf", "application/pdf", "%PDF-1.4 sample".getBytes());
        String res = mvc.perform(multipart("/api/v1/imports/candidates").file(file)
                        .header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                        .header(TenantIdentityFilter.DEV_ROLES_HEADER, "RECRUITER")
                        .param("fullName", "Sam Lee")
                        .param("email", UUID.randomUUID() + "@example.test"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        JsonNode node = json.readTree(res);
        UUID candidate = UUID.fromString(node.get("candidateProfileId").asText());
        db.update(
                "INSERT INTO consent_records (id, candidate_profile_id, tenant_id, consent_kind, consent_value, source) "
                        + "VALUES (?, ?, ?, 'DATA_PROCESSING_TOS', true, 'APPLY_FLOW')",
                UUID.randomUUID(), candidate, tenant);
        return new UUID[] {candidate, UUID.fromString(node.get("resumeId").asText())};
    }

    private UUID request(UUID tenant, UUID candidate, String kind) throws Exception {
        String body = """
                {"candidateProfileId":"%s","kind":"%s","requesterContact":"sam@example.test","note":"Asked by email"}
                """.formatted(candidate, kind);
        String res = mvc.perform(as(post("/api/v1/privacy/requests"), tenant, "RECRUITER")
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("OPEN"))
                .andExpect(jsonPath("$.candidateName").value("Sam Lee"))
                .andReturn().getResponse().getContentAsString();
        return UUID.fromString(json.readTree(res).get("id").asText());
    }

    private int count(String table, String column, UUID id) {
        return db.queryForObject("SELECT count(*) FROM " + table + " WHERE " + column + " = ?", Integer.class, id);
    }

    @Test
    void accessExportHoldsTheProfileResumesAndConsentAndCompletesTheRequest() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID[] p = person(tenant);
        UUID req = request(tenant, p[0], "ACCESS");

        String export = mvc.perform(as(get("/api/v1/privacy/requests/{id}/export", req), tenant, "TENANT_ADMIN"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        JsonNode doc = json.readTree(export);
        assertThat(doc.at("/profile/full_name").asText()).isEqualTo("Sam Lee");
        assertThat(doc.get("resumes")).hasSize(1);
        assertThat(doc.at("/resumes/0/s3_key").isMissingNode()).isTrue(); // internal key not shown
        assertThat(doc.get("consentRecords")).hasSize(1);
        // IATS-232: application-service's part is in the same answer.
        assertThat(doc.at("/applicationData/applications").isArray()).isTrue();

        mvc.perform(as(get("/api/v1/privacy/requests/{id}", req), tenant, "RECRUITER"))
                .andExpect(jsonPath("$.status").value("COMPLETED"));
    }

    @Test
    void anExportMissingApplicationDataLeavesTheRequestOpen() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID[] p = person(tenant);
        com.jobocate.candidate.support.FakeApplicationData.UNREACHABLE.put(p[0], true);
        UUID req = request(tenant, p[0], "ACCESS");

        String export = mvc.perform(as(get("/api/v1/privacy/requests/{id}/export", req), tenant, "TENANT_ADMIN"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertThat(json.readTree(export).at("/applicationData/status").asText()).isEqualTo("NOT_COLLECTED");
        mvc.perform(as(get("/api/v1/privacy/requests/{id}", req), tenant, "RECRUITER"))
                .andExpect(jsonPath("$.status").value("OPEN"));
    }

    @Test
    void eraseRemovesFilesRowsAndProfileButKeepsProofOfTheRequest() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID[] p = person(tenant);
        String key = db.queryForObject("SELECT s3_key FROM resumes WHERE id = ?", String.class, p[1]);
        assertThat(storage.stored(key)).isPresent();
        UUID access = request(tenant, p[0], "ACCESS");
        UUID req = request(tenant, p[0], "DELETION");

        mvc.perform(as(post("/api/v1/privacy/requests/{id}/erase", req), tenant, "TENANT_ADMIN"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("COMPLETED"))
                .andExpect(jsonPath("$.requesterContact").doesNotExist())
                .andExpect(jsonPath("$.candidateName").doesNotExist());

        assertThat(storage.stored(key)).isEmpty();
        assertThat(count("candidate_profiles", "id", p[0])).isZero();
        assertThat(count("resumes", "candidate_profile_id", p[0])).isZero();
        assertThat(count("consent_records", "candidate_profile_id", p[0])).isZero();
        assertThat(db.queryForObject(
                        "SELECT count(*) FROM candidate_event_outbox WHERE aggregate_id = ? AND event_type = 'candidate.erased'",
                        Integer.class, p[0]))
                .isEqualTo(1);
        assertThat(db.queryForObject(
                        "SELECT count(*) FROM candidate_event_outbox WHERE partition_key = ? AND event_type LIKE 'resume.%'",
                        Integer.class, p[0].toString()))
                .isZero();
        // The person's other open request is answered by the erasure, and has nothing left to export.
        mvc.perform(as(get("/api/v1/privacy/requests/{id}", access), tenant, "RECRUITER"))
                .andExpect(jsonPath("$.status").value("COMPLETED"))
                .andExpect(jsonPath("$.requesterContact").doesNotExist());
        mvc.perform(as(get("/api/v1/privacy/requests/{id}/export", access), tenant, "COMPLIANCE_ADMIN"))
                .andExpect(status().isConflict());
        // Erasing twice is refused.
        mvc.perform(as(post("/api/v1/privacy/requests/{id}/erase", req), tenant, "TENANT_ADMIN"))
                .andExpect(status().isConflict());
    }

    @Test
    void aRecruiterCannotErase() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID[] p = person(tenant);
        UUID req = request(tenant, p[0], "DELETION");
        mvc.perform(as(post("/api/v1/privacy/requests/{id}/erase", req), tenant, "RECRUITER"))
                .andExpect(status().isForbidden());
        assertThat(count("candidate_profiles", "id", p[0])).isEqualTo(1);
    }

    @Test
    void anotherFirmSeesNeitherTheRequestNorTheCandidate() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID other = UUID.randomUUID();
        UUID[] p = person(tenant);
        UUID req = request(tenant, p[0], "DELETION");

        mvc.perform(as(get("/api/v1/privacy/requests/{id}", req), other, "TENANT_ADMIN"))
                .andExpect(status().isNotFound());
        mvc.perform(as(post("/api/v1/privacy/requests/{id}/erase", req), other, "TENANT_ADMIN"))
                .andExpect(status().isNotFound());
        mvc.perform(as(get("/api/v1/privacy/requests"), other, "RECRUITER"))
                .andExpect(jsonPath("$.length()").value(0));
        mvc.perform(as(post("/api/v1/privacy/requests"), other, "RECRUITER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"candidateProfileId\":\"" + p[0] + "\",\"kind\":\"ACCESS\"}"))
                .andExpect(status().isNotFound());
        assertThat(count("candidate_profiles", "id", p[0])).isEqualTo(1);
    }

    @Test
    void declineNeedsAReason() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID[] p = person(tenant);
        UUID req = request(tenant, p[0], "DELETION");
        mvc.perform(as(post("/api/v1/privacy/requests/{id}/decline", req), tenant, "TENANT_ADMIN")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"reason\":\" \"}"))
                .andExpect(status().isUnprocessableEntity());
        mvc.perform(as(post("/api/v1/privacy/requests/{id}/decline", req), tenant, "TENANT_ADMIN")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"Could not verify identity\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("DECLINED"));
    }

    // IATS-246: a full export holds background checks, scorecards and offers, and declining a
    // deletion request defeats it, so both are for the firm's admins. Recruiters may log requests.
    @Test
    void onlyAdminsExportOrDecline() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID[] p = person(tenant);
        UUID access = request(tenant, p[0], "ACCESS");
        UUID deletion = request(tenant, p[0], "DELETION");
        for (String role : new String[] {"RECRUITER", "HIRING_MANAGER", "INTERVIEWER"}) {
            mvc.perform(as(get("/api/v1/privacy/requests/{id}/export", access), tenant, role))
                    .andExpect(status().isForbidden());
            mvc.perform(as(post("/api/v1/privacy/requests/{id}/decline", deletion), tenant, role)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"reason\":\"Could not verify identity\"}"))
                    .andExpect(status().isForbidden());
        }
        mvc.perform(as(get("/api/v1/privacy/requests"), tenant, "HIRING_MANAGER"))
                .andExpect(status().isForbidden());
        mvc.perform(as(post("/api/v1/privacy/requests/{id}/erase", deletion), tenant, "COMPLIANCE_ADMIN"))
                .andExpect(status().isOk());
    }
}
