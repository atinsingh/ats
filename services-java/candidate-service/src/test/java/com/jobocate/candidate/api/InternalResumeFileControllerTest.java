package com.jobocate.candidate.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jobocate.candidate.IntegrationTestBase;
import com.jobocate.candidate.infrastructure.persistence.CandidateJpaRepository;
import com.jobocate.candidate.infrastructure.persistence.CandidateProfileEntity;
import com.jobocate.candidate.infrastructure.persistence.ResumeEntity;
import com.jobocate.candidate.infrastructure.persistence.ResumeJpaRepository;
import com.jobocate.candidate.infrastructure.storage.ResumeStorage;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/** IATS-273: the CV a recruiter attaches to a submittal sent from Insyght. */
@AutoConfigureMockMvc
@TestPropertySource(properties = "jobocate.internal-token=file-test-token")
class InternalResumeFileControllerTest extends IntegrationTestBase {

    @Autowired MockMvc mvc;
    @Autowired CandidateJpaRepository candidates;
    @Autowired ResumeJpaRepository resumes;
    @Autowired ResumeStorage storage;

    private UUID person(UUID tenant, boolean erased) {
        CandidateProfileEntity c = new CandidateProfileEntity();
        c.setId(UUID.randomUUID());
        c.setTenantId(tenant);
        c.setFullName("Test Person");
        c.setEmail(UUID.randomUUID() + "@example.test");
        if (erased) c.markDeleted(Instant.now());
        return candidates.saveAndFlush(c).getId();
    }

    private UUID resume(UUID tenant, UUID person, String name, String text, boolean isDefault) {
        UUID id = UUID.randomUUID();
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
        ResumeEntity r = new ResumeEntity();
        r.setId(id);
        r.setTenantId(tenant);
        r.setCandidateProfileId(person);
        r.setOriginalFilename(name);
        r.setMimeType("application/pdf");
        r.setSizeBytes(bytes.length);
        r.setS3Key(storage.putObject(tenant, person, id, "application/pdf", "resume.pdf", bytes));
        r.setDefault(isDefault);
        resumes.saveAndFlush(r);
        return id;
    }

    private ResultActions file(String token, UUID tenant, UUID person, UUID resumeId) throws Exception {
        var req = get("/internal/v1/candidates/{id}/resume-file", person).header("X-Jobocate-Tenant-Id", tenant.toString());
        if (resumeId != null) req = req.param("resumeId", resumeId.toString());
        return mvc.perform(token == null ? req : req.header("Authorization", "Bearer " + token));
    }

    @Test
    void givesTheDefaultCvOnlyToTheSameFirm() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID p = person(tenant, false);
        resume(tenant, p, "old.pdf", "%PDF old", false);
        resume(tenant, p, "Sam\r\nX-Evil: 1.pdf", "%PDF default", true);
        file("file-test-token", tenant, p, null).andExpect(status().isOk())
                .andExpect(content().bytes("%PDF default".getBytes(StandardCharsets.UTF_8)))
                .andExpect(header().string("X-Resume-Filename", "Sam__X-Evil_ 1.pdf"));
        file("file-test-token", UUID.randomUUID(), p, null).andExpect(status().isNotFound());
        file(null, tenant, p, null).andExpect(status().is4xxClientError());
    }

    @Test
    void aResumeOfAnotherPersonOrAnErasedPersonIsNotFound() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID p = person(tenant, false);
        UUID other = person(tenant, false);
        UUID theirs = resume(tenant, other, "theirs.pdf", "%PDF theirs", true);
        file("file-test-token", tenant, p, theirs).andExpect(status().isNotFound());
        UUID gone = person(tenant, true);
        file("file-test-token", tenant, gone, null).andExpect(status().isNotFound());
        file("file-test-token", tenant, p, null).andExpect(status().isNotFound());
    }
}
