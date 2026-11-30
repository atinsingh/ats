package com.jobocate.application.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jobocate.application.IntegrationTestBase;
import com.jobocate.application.infrastructure.persistence.EventOutboxJpaRepository;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

@AutoConfigureMockMvc
class InternalIntakeApplicationControllerTest extends IntegrationTestBase {

    // application.yml's dev default; the internal-token filter checks it on /internal/**.
    private static final String TOKEN = "jobocate-internal-dev-token";

    @Autowired MockMvc mvc;
    @Autowired EventOutboxJpaRepository outbox;

    private ResultActions create(String token, UUID tenant, String body) throws Exception {
        return mvc.perform(post("/internal/v1/applications")
                .header("Authorization", "Bearer " + token)
                .header("X-Jobocate-Tenant-Id", tenant.toString())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body));
    }

    private static String body(UUID job, UUID candidate, UUID resume, String extra) {
        return "{\"jobId\":\"" + job + "\",\"candidateProfileId\":\"" + candidate
                + "\",\"resumeId\":\"" + resume + "\"" + extra + "}";
    }

    @Test
    void createsTheApplicationWithItsResumeAndSource() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID resume = UUID.randomUUID();
        long eventsBefore = outbox.count();

        create(TOKEN, tenant, body(job, UUID.randomUUID(), resume,
                        ",\"source\":\"JOB_BOARD\",\"sourceDetail\":\"indeed\""))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.tenantId").value(tenant.toString()))
                .andExpect(jsonPath("$.status").value("APPLIED"))
                .andExpect(jsonPath("$.source").value("JOB_BOARD"))
                .andExpect(jsonPath("$.sourceDetail").value("indeed"))
                .andExpect(jsonPath("$.resumeIdUsed").value(resume.toString()));

        assertThat(outbox.count()).isEqualTo(eventsBefore + 1);
    }

    @Test
    void defaultsToTheApplyLinkSource() throws Exception {
        create(TOKEN, UUID.randomUUID(), body(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), ""))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.source").value("APPLY_LINK"));
    }

    @Test
    void aReplayReturnsTheSameApplicationAndASecondOneIsRefused() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID candidate = UUID.randomUUID();
        String key = ",\"idempotencyKey\":\"apply-" + UUID.randomUUID() + "\"";

        String first = create(TOKEN, tenant, body(job, candidate, UUID.randomUUID(), key))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String id = first.replaceAll(".*\"id\":\"([^\"]+)\".*", "$1");

        create(TOKEN, tenant, body(job, candidate, UUID.randomUUID(), key))
                .andExpect(jsonPath("$.id").value(id));

        create(TOKEN, tenant, body(job, candidate, UUID.randomUUID(), ""))
                .andExpect(status().isConflict());

        // The same person and job in another firm is a separate application.
        create(TOKEN, UUID.randomUUID(), body(job, candidate, UUID.randomUUID(), ""))
                .andExpect(status().isCreated());
    }

    @Test
    void needsAResumeAndTheInternalToken() throws Exception {
        create(TOKEN, UUID.randomUUID(),
                        "{\"jobId\":\"" + UUID.randomUUID() + "\",\"candidateProfileId\":\"" + UUID.randomUUID() + "\"}")
                .andExpect(status().isBadRequest());

        create("wrong", UUID.randomUUID(), body(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), ""))
                .andExpect(status().isUnauthorized());
    }
}
