package com.jobocate.candidate.infrastructure.events;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.candidate.IntegrationTestBase;
import com.jobocate.candidate.application.ResumeService;
import com.jobocate.candidate.infrastructure.persistence.CandidateJpaRepository;
import com.jobocate.candidate.infrastructure.persistence.CandidateProfileEntity;
import com.jobocate.candidate.infrastructure.persistence.ResumeEntity;
import com.jobocate.candidate.infrastructure.persistence.ResumeJpaRepository;
import com.jobocate.candidate.infrastructure.persistence.ResumeParserStatus;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import com.jobocate.candidate.application.TrustService;

/** IATS-201: parser events land only on the event tenant's resume, and replays are dropped. */
class ResumeParsedListenerTest extends IntegrationTestBase {

    private static final UUID TENANT = UUID.fromString("00000000-0000-0000-0000-0000000020aa");
    private static final UUID OTHER = UUID.fromString("00000000-0000-0000-0000-0000000020bb");

    @Autowired ResumeService service;
    @Autowired CandidateJpaRepository candidates;
    @Autowired ResumeJpaRepository resumes;
    @Autowired JdbcTemplate jdbc;
    @Autowired TrustService trust;

    private ResumeParsedListener listener;

    @BeforeEach
    void setUp() {
        listener = new ResumeParsedListener(service, new ObjectMapper(), new SimpleMeterRegistry());
    }

    private ResumeEntity resume() {
        CandidateProfileEntity c = new CandidateProfileEntity();
        c.setId(UUID.randomUUID());
        c.setTenantId(TENANT);
        c.setFullName("Sample Person");
        c.setEmail(UUID.randomUUID() + "@example.test");
        candidates.saveAndFlush(c);
        ResumeEntity r = new ResumeEntity();
        r.setId(UUID.randomUUID());
        r.setCandidateProfileId(c.getId());
        r.setTenantId(TENANT);
        r.setOriginalFilename("cv.pdf");
        r.setMimeType("application/pdf");
        r.setSizeBytes(100);
        r.setS3Key("tenants/" + TENANT + "/candidates/" + c.getId() + "/resumes/x/cv.pdf");
        r.setVersionLabel("v1");
        return resumes.saveAndFlush(r);
    }

    private static String event(UUID eventId, UUID tenant, UUID resumeId, boolean failed, String error) {
        return """
                {"type":"RESUME_PARSED","event_id":"%s","tenant_id":"%s","resume_id":"%s",
                 "failed":%s,"error":%s,"full_name":"Sample Person","parser_version":"0.3.0"}
                """.formatted(eventId, tenant, resumeId, failed, error == null ? "null" : "\"" + error + "\"");
    }

    @Test
    void eventFromAnotherTenantIsDropped() {
        ResumeEntity r = resume();
        listener.onMessage(event(UUID.randomUUID(), OTHER, r.getId(), false, null));
        assertThat(resumes.findById(r.getId()).orElseThrow().getParserStatus())
                .isEqualTo(ResumeParserStatus.PENDING);
    }

    @Test
    void unreadableFileIsMarkedFailedWithTheReason() {
        ResumeEntity r = resume();
        listener.onMessage(event(UUID.randomUUID(), TENANT, r.getId(), true, "The PDF has no text layer."));
        ResumeEntity after = resumes.findById(r.getId()).orElseThrow();
        assertThat(after.getParserStatus()).isEqualTo(ResumeParserStatus.FAILED);
        assertThat(after.getParserError()).isEqualTo("The PDF has no text layer.");
    }

    @Test
    void replayedEventIsAppliedOnce() {
        ResumeEntity r = resume();
        UUID eventId = UUID.randomUUID();
        listener.onMessage(event(eventId, TENANT, r.getId(), false, null));
        assertThat(resumes.findById(r.getId()).orElseThrow().getParserStatus())
                .isEqualTo(ResumeParserStatus.PARSED);
        // Same id again, now claiming failure: must be ignored.
        listener.onMessage(event(eventId, TENANT, r.getId(), true, "late duplicate"));
        assertThat(resumes.findById(r.getId()).orElseThrow().getParserStatus())
                .isEqualTo(ResumeParserStatus.PARSED);
    }

    @Test
    void trustSignalsFromTheParserStayAListAndReachTheTrustReport() {
        ResumeEntity r = resume();
        String body = """
                {"type":"RESUME_PARSED","event_id":"%s","tenant_id":"%s","resume_id":"%s","failed":false,
                 "full_name":"Sample Person","parser_version":"0.4.0",
                 "structured":{"text_status":"OK","trust_signals":[{"code":"KEYWORD_STUFFING","severity":"low",
                   "reason":"5 terms are listed more than once on one line.","lines":[7],"excerpt":"Java, Java"}],
                   "work_history":[{"employer":"Acme","months":12}]}}
                """.formatted(UUID.randomUUID(), TENANT, r.getId());
        listener.onMessage(body);

        assertThat(jdbc.queryForObject(
                "SELECT jsonb_typeof(structured->'trust_signals') FROM resume_parsed_fields WHERE resume_id = ?",
                String.class, r.getId())).isEqualTo("array");
        TrustService.TrustReport report = trust.report(TENANT, r.getCandidateProfileId());
        assertThat(report.level()).isEqualTo("LOW");
        assertThat(report.signals()).extracting(TrustService.Signal::code).contains("KEYWORD_STUFFING");
    }
}
