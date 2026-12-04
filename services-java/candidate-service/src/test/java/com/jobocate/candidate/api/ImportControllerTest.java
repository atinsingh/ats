package com.jobocate.candidate.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.candidate.IntegrationTestBase;
import com.jobocate.candidate.infrastructure.persistence.CandidateJpaRepository;
import com.jobocate.candidate.infrastructure.persistence.CandidateProfileEntity;
import com.jobocate.candidate.infrastructure.persistence.ConsentRecordJpaRepository;
import com.jobocate.candidate.infrastructure.persistence.ResumeEntity;
import com.jobocate.candidate.infrastructure.persistence.ResumeJpaRepository;
import com.jobocate.candidate.infrastructure.persistence.ResumeSource;
import com.jobocate.platform.security.TenantIdentityFilter;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockMultipartHttpServletRequestBuilder;

@AutoConfigureMockMvc
class ImportControllerTest extends IntegrationTestBase {

    private static final byte[] DOCX = new byte[] {'P', 'K', 3, 4, 1, 2, 3};

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired CandidateJpaRepository candidates;
    @Autowired ResumeJpaRepository resumes;
    @Autowired ConsentRecordJpaRepository consents;

    private static MockMultipartHttpServletRequestBuilder row(UUID tenant, String email) {
        return row(tenant, email, "RECRUITER");
    }

    private static MockMultipartHttpServletRequestBuilder row(UUID tenant, String email, String role) {
        MockMultipartHttpServletRequestBuilder req = multipart("/api/v1/imports/candidates");
        req.header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                .header(TenantIdentityFilter.DEV_ROLES_HEADER, role)
                .param("fullName", "Sam Lee")
                .param("email", email)
                .param("city", "Toronto")
                .param("headline", "Java developer")
                .param("batch", "bullhorn-export-2026-11");
        return req;
    }

    private static MockMultipartFile docx(byte[] bytes) {
        return new MockMultipartFile(
                "resume", "Sam Lee.docx",
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document", bytes);
    }

    @Test
    void aRowWithAResumeKeepsBothWithTheImportSourceAndNoInventedConsent() throws Exception {
        UUID tenant = UUID.randomUUID();
        String res = mvc.perform(row(tenant, "sam@example.test").file(docx(DOCX)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.profileCreated").value(true))
                .andExpect(jsonPath("$.resumeAlreadyKept").value(false))
                .andReturn().getResponse().getContentAsString();
        UUID profileId = UUID.fromString(json.readTree(res).get("candidateProfileId").asText());
        UUID resumeId = UUID.fromString(json.readTree(res).get("resumeId").asText());

        CandidateProfileEntity p = candidates.findById(profileId).orElseThrow();
        assertThat(p.getLocationCity()).isEqualTo("Toronto");
        assertThat(p.getHeadline()).isEqualTo("Java developer");
        ResumeEntity r = resumes.findById(resumeId).orElseThrow();
        assertThat(r.getSource()).isEqualTo(ResumeSource.IMPORT);
        assertThat(r.getSourceDetail()).isEqualTo("bullhorn-export-2026-11");
        assertThat(r.getTenantId()).isEqualTo(tenant);
        assertThat(consents.findByTenantIdAndCandidateProfileIdOrderByRecordedAtDesc(tenant, profileId)).isEmpty();

        // Importing the same file again keeps one copy.
        mvc.perform(row(tenant, "sam@example.test").file(docx(DOCX)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.resumeAlreadyKept").value(true))
                .andExpect(jsonPath("$.resumeId").value(resumeId.toString()));
        assertThat(resumes.findByCandidateProfileIdOrderByCreatedAtDesc(profileId)).hasSize(1);
    }

    @Test
    void aRowWithoutAResumeMatchesTheProfileAndNeverOverwritesIt() throws Exception {
        UUID tenant = UUID.randomUUID();
        CandidateProfileEntity existing = new CandidateProfileEntity();
        existing.setId(UUID.randomUUID());
        existing.setTenantId(tenant);
        existing.setFullName("Samantha Lee");
        existing.setEmail("sam@example.test");
        existing.setHeadline("Senior Java developer");
        candidates.saveAndFlush(existing);

        mvc.perform(row(tenant, "SAM@example.test"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.profileCreated").value(false))
                .andExpect(jsonPath("$.candidateProfileId").value(existing.getId().toString()));

        CandidateProfileEntity after = candidates.findById(existing.getId()).orElseThrow();
        assertThat(after.getFullName()).isEqualTo("Samantha Lee");
        assertThat(after.getHeadline()).isEqualTo("Senior Java developer");
        assertThat(after.getLocationCity()).isEqualTo("Toronto");

        // The same person in another firm is a separate profile.
        mvc.perform(row(UUID.randomUUID(), "sam@example.test"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.profileCreated").value(true));
    }

    @Test
    void refusesABadEmailOrAFileThatIsNotAResume() throws Exception {
        UUID tenant = UUID.randomUUID();
        mvc.perform(row(tenant, "not-an-email")).andExpect(status().isUnprocessableEntity());
        mvc.perform(row(tenant, "x@example.test")
                        .file(new MockMultipartFile("resume", "cv.pdf", "application/pdf",
                                "not a pdf".getBytes(StandardCharsets.US_ASCII))))
                .andExpect(status().isUnsupportedMediaType());
        assertThat(candidates.findByTenantAndEmail(tenant, "x@example.test")).isEmpty();
    }

    @Test
    void candidatesCannotImport() throws Exception {
        mvc.perform(row(UUID.randomUUID(), "y@example.test", "CANDIDATE"))
                .andExpect(status().isForbidden());
    }
}
