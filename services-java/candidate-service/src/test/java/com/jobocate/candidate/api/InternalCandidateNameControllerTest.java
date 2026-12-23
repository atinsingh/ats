package com.jobocate.candidate.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jobocate.candidate.IntegrationTestBase;
import com.jobocate.candidate.infrastructure.persistence.CandidateJpaRepository;
import com.jobocate.candidate.infrastructure.persistence.CandidateProfileEntity;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/** IATS-271: application-service masks a person's real name on a client's initials-only shortlist. */
@AutoConfigureMockMvc
@TestPropertySource(properties = "jobocate.internal-token=name-test-token")
class InternalCandidateNameControllerTest extends IntegrationTestBase {

    @Autowired MockMvc mvc;
    @Autowired CandidateJpaRepository candidates;

    private UUID save(UUID tenant, String name, boolean erased) {
        CandidateProfileEntity c = new CandidateProfileEntity();
        c.setId(UUID.randomUUID());
        c.setTenantId(tenant);
        c.setFullName(name);
        c.setEmail(UUID.randomUUID() + "@example.test");
        if (erased) c.markDeleted(Instant.now());
        return candidates.saveAndFlush(c).getId();
    }

    private ResultActions name(String token, UUID tenant, UUID id) throws Exception {
        var req = get("/internal/v1/candidates/{id}/name", id).header("X-Jobocate-Tenant-Id", tenant.toString());
        return mvc.perform(token == null ? req : req.header("Authorization", "Bearer " + token));
    }

    @Test
    void givesTheNameOnlyToTheInternalCallerOfTheSameFirm() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID id = save(tenant, "José O’Brien", false);
        name("name-test-token", tenant, id).andExpect(status().isOk())
                .andExpect(jsonPath("$.fullName").value("José O’Brien"))
                .andExpect(jsonPath("$.email").doesNotExist());
        name("name-test-token", UUID.randomUUID(), id).andExpect(status().isNotFound());
        name("name-test-token", tenant, save(tenant, "Gone Person", true)).andExpect(status().isNotFound());
        name(null, tenant, id).andExpect(status().is4xxClientError());
        name("wrong", tenant, id).andExpect(status().is4xxClientError());
    }
}
