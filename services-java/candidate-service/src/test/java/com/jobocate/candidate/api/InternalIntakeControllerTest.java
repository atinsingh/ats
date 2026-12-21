package com.jobocate.candidate.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.candidate.IntegrationTestBase;
import com.jobocate.candidate.infrastructure.persistence.CandidateJpaRepository;
import com.jobocate.candidate.infrastructure.persistence.ConsentRecordEntity;
import com.jobocate.candidate.infrastructure.persistence.ConsentRecordEntity.ConsentKind;
import com.jobocate.candidate.infrastructure.persistence.ConsentRecordJpaRepository;
import com.jobocate.candidate.infrastructure.persistence.EventOutboxJpaRepository;
import com.jobocate.candidate.infrastructure.persistence.ResumeEntity;
import com.jobocate.candidate.infrastructure.persistence.ResumeJpaRepository;
import com.jobocate.candidate.infrastructure.persistence.ResumeParserStatus;
import com.jobocate.candidate.infrastructure.persistence.ResumeSource;
import com.jobocate.candidate.infrastructure.storage.InMemoryResumeStorage;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockMultipartHttpServletRequestBuilder;

@AutoConfigureMockMvc
@TestPropertySource(properties = "jobocate.internal-token=intake-test-token")
class InternalIntakeControllerTest extends IntegrationTestBase {

    private static final String PDF = "application/pdf";
    private static final byte[] PDF_BYTES = "%PDF-1.7 a resume".getBytes(StandardCharsets.US_ASCII);

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired CandidateJpaRepository candidates;
    @Autowired ResumeJpaRepository resumes;
    @Autowired ConsentRecordJpaRepository consents;
    @Autowired EventOutboxJpaRepository outbox;
    @Autowired InMemoryResumeStorage storage;

    private MockMultipartHttpServletRequestBuilder intake(
            UUID tenant, String email, MockMultipartFile file) {
        return intake("intake-test-token", tenant, email, file);
    }

    private MockMultipartHttpServletRequestBuilder intake(
            String token, UUID tenant, String email, MockMultipartFile file) {
        return withoutAiNotice(token, tenant, email, file).param("aiNoticeVersion", "ai-2026-12");
    }

    private MockMultipartHttpServletRequestBuilder withoutAiNotice(
            String token, UUID tenant, String email, MockMultipartFile file) {
        MockMultipartHttpServletRequestBuilder req = multipart("/internal/v1/intake/resumes");
        if (file != null) req.file(file);
        req.header("Authorization", "Bearer " + token)
                .header("X-Jobocate-Tenant-Id", tenant.toString())
                .param("fullName", "Priya Sharma")
                .param("email", email)
                .param("phone", "+1 416 555 0100")
                .param("source", "JOB_BOARD")
                .param("sourceDetail", "indeed")
                .param("privacyNoticeVersion", "privacy-2026-12")
                .param("userAgent", "test-agent");
        return req;
    }

    private static MockMultipartFile pdf(byte[] bytes) {
        return new MockMultipartFile("resume", "Priya Sharma CV.pdf", PDF, bytes);
    }

    private JsonNode body(ResultActions result) throws Exception {
        return json.readTree(result.andReturn().getResponse().getContentAsString());
    }

    @Test
    void keepsTheResumeWithItsSourceConsentAndAParseRequest() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        long eventsBefore = outbox.count();

        JsonNode res = body(mvc.perform(intake(tenant, "Priya@Example.test", pdf(PDF_BYTES))
                        .param("jobId", job.toString()))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.profileCreated").value(true))
                .andExpect(jsonPath("$.replayed").value(false)));

        UUID profileId = UUID.fromString(res.get("candidateProfileId").asText());
        UUID resumeId = UUID.fromString(res.get("resumeId").asText());

        var profile = candidates.findById(profileId).orElseThrow();
        assertThat(profile.getTenantId()).isEqualTo(tenant);
        assertThat(profile.getEmail()).isEqualTo("priya@example.test");
        assertThat(profile.getPhone()).isEqualTo("+1 416 555 0100");
        assertThat(profile.isConsentSearchable()).isFalse();

        ResumeEntity resume = resumes.findById(resumeId).orElseThrow();
        assertThat(resume.getTenantId()).isEqualTo(tenant);
        assertThat(resume.getSource()).isEqualTo(ResumeSource.JOB_BOARD);
        assertThat(resume.getSourceDetail()).isEqualTo("indeed");
        assertThat(resume.getJobId()).isEqualTo(job);
        assertThat(resume.getReceivedAt()).isNotNull();
        assertThat(resume.getContentSha256()).hasSize(64);
        assertThat(resume.getParserStatus()).isEqualTo(ResumeParserStatus.IN_PROGRESS);
        assertThat(resume.getS3Key()).contains(tenant.toString());
        assertThat(storage.stored(resume.getS3Key())).hasValueSatisfying(b -> assertThat(b).isEqualTo(PDF_BYTES));

        List<ConsentRecordEntity> given =
                consents.findByTenantIdAndCandidateProfileIdOrderByRecordedAtDesc(tenant, profileId);
        assertThat(given).extracting(ConsentRecordEntity::getConsentKind)
                .containsExactlyInAnyOrder(ConsentKind.DATA_PROCESSING_TOS, ConsentKind.AI_SCREENING_NOTICE);
        assertThat(given).allSatisfy(c -> {
            assertThat(c.getConsentValue()).isTrue();
            assertThat(c.getSource()).isEqualTo(ConsentRecordEntity.ConsentSource.APPLY_FLOW);
        });

        assertThat(outbox.count()).isEqualTo(eventsBefore + 1);
    }

    @Test
    void reusesTheProfileInTheSameTenantButNotAcrossTenants() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID other = UUID.randomUUID();

        UUID first = UUID.fromString(body(mvc.perform(intake(tenant, "sam@example.test", pdf(PDF_BYTES)))
                .andExpect(status().isCreated())).get("candidateProfileId").asText());

        byte[] newer = "%PDF-1.7 an updated resume".getBytes(StandardCharsets.US_ASCII);
        mvc.perform(intake(tenant, "SAM@example.test", pdf(newer)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.profileCreated").value(false))
                .andExpect(jsonPath("$.candidateProfileId").value(first.toString()));

        UUID elsewhere = UUID.fromString(body(mvc.perform(intake(other, "sam@example.test", pdf(PDF_BYTES)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.profileCreated").value(true))).get("candidateProfileId").asText());
        assertThat(elsewhere).isNotEqualTo(first);
        assertThat(resumes.findByCandidateProfileIdOrderByCreatedAtDesc(first)).hasSize(2);
    }

    @Test
    void theSameFileForTheSameJobIsNotStoredTwice() throws Exception {
        UUID tenant = UUID.randomUUID();
        String job = UUID.randomUUID().toString();
        JsonNode first = body(mvc.perform(intake(tenant, "lee@example.test", pdf(PDF_BYTES)).param("jobId", job))
                .andExpect(status().isCreated()));

        mvc.perform(intake(tenant, "lee@example.test", pdf(PDF_BYTES)).param("jobId", job))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.replayed").value(true))
                .andExpect(jsonPath("$.resumeId").value(first.get("resumeId").asText()));
    }

    @Test
    void refusesAMissingResumeOrAFileThatIsNotAResume() throws Exception {
        UUID tenant = UUID.randomUUID();
        mvc.perform(intake(tenant, "a@example.test", null))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.error.code").value("resume_validation_failed"));

        // Says it is a PDF but is not one.
        mvc.perform(intake(tenant, "a@example.test", pdf("MZ fake".getBytes(StandardCharsets.US_ASCII))))
                .andExpect(status().isUnsupportedMediaType());

        mvc.perform(intake(tenant, "a@example.test",
                        new MockMultipartFile("resume", "cv.png", "image/png", new byte[] {1, 2, 3})))
                .andExpect(status().isUnsupportedMediaType());

        byte[] huge = new byte[10 * 1024 * 1024 + 1];
        System.arraycopy(PDF_BYTES, 0, huge, 0, PDF_BYTES.length);
        mvc.perform(intake(tenant, "a@example.test", pdf(huge)))
                .andExpect(status().isPayloadTooLarge());

        assertThat(candidates.findByTenantAndEmail(tenant, "a@example.test")).isEmpty();
    }

    @Test
    void refusesWithoutTheNoticesOrAValidEmail() throws Exception {
        UUID tenant = UUID.randomUUID();
        mvc.perform(intake(tenant, "not-an-email", pdf(PDF_BYTES)))
                .andExpect(status().isUnprocessableEntity());
        mvc.perform(withoutAiNotice("intake-test-token", tenant, "b@example.test", pdf(PDF_BYTES))
                        .param("aiNoticeVersion", " "))
                .andExpect(status().isUnprocessableEntity());
        assertThat(candidates.findByTenantAndEmail(tenant, "b@example.test")).isEmpty();
    }

    @Test
    void needsTheInternalToken() throws Exception {
        mvc.perform(intake("wrong", UUID.randomUUID(), "c@example.test", pdf(PDF_BYTES)))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void anArchiveFileIsKeptOnceWithoutConsentAndWaitsInTheBulkLane() throws Exception {
        UUID tenant = UUID.randomUUID();
        String email = UUID.randomUUID() + "@example.test";
        java.util.function.Function<String, MockMultipartHttpServletRequestBuilder> send = token -> {
            MockMultipartHttpServletRequestBuilder req = multipart("/internal/v1/intake/archive");
            req.file(pdf(PDF_BYTES)).header("Authorization", "Bearer " + token)
                    .header("X-Jobocate-Tenant-Id", tenant.toString())
                    .param("fullName", "Ana Abara").param("email", email).param("batch", "archive-2026");
            return req;
        };
        mvc.perform(send.apply("wrong")).andExpect(status().isUnauthorized());
        JsonNode first = body(mvc.perform(send.apply("intake-test-token")).andExpect(status().isCreated()));
        mvc.perform(send.apply("intake-test-token")).andExpect(status().isOk())
                .andExpect(jsonPath("$.resumeAlreadyKept").value(true));

        UUID resumeId = UUID.fromString(first.get("resumeId").asText());
        assertThat(resumes.findById(resumeId).orElseThrow().getSource()).isEqualTo(ResumeSource.IMPORT);
        assertThat(outbox.findAll().stream().filter(e -> resumeId.equals(e.getAggregateId())).toList())
                .singleElement().satisfies(e -> assertThat(e.getTopic()).isEqualTo("jobocate.resume.raw.bulk"));
        // Someone who applies after the archive file is still handed over first.
        JsonNode live = body(mvc.perform(intake(tenant, UUID.randomUUID() + "@example.test", pdf(PDF_BYTES)))
                .andExpect(status().isCreated()));
        var order = outbox.findDue(java.time.Instant.now().plusSeconds(5), org.springframework.data.domain.PageRequest.of(0, 10_000))
                .stream().map(e -> e.getAggregateId().toString()).toList();
        assertThat(order.indexOf(live.get("resumeId").asText())).isNotNegative().isLessThan(order.indexOf(resumeId.toString()));
        assertThat(consents.findAll().stream()
                .filter(c -> first.get("candidateProfileId").asText().equals(c.getCandidateProfileId().toString()))).isEmpty();
    }
}
