package com.jobocate.job.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.job.IntegrationTestBase;
import com.jobocate.platform.security.TenantIdentityFilter;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/** IATS-271: application-service reads how a client wants names shown before it makes a link. */
@AutoConfigureMockMvc
class InternalClientSettingsControllerTest extends IntegrationTestBase {

    private static final String TOKEN = "Bearer jobocate-internal-dev-token";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;

    private ResultActions settings(UUID tenant, String client, String token) throws Exception {
        var req = get("/internal/v1/clients/{id}/shortlist-settings", client).header("X-Jobocate-Tenant-Id", tenant.toString());
        return mvc.perform(token == null ? req : req.header("Authorization", token));
    }

    @Test
    void givesTheClientsNameDisplayOnlyToTheInternalCallerOfTheSameFirm() throws Exception {
        UUID tenant = UUID.randomUUID();
        String id = json.readTree(mvc.perform(post("/api/v1/clients")
                                .header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"name\":\"Quiet Co\",\"candidateNameDisplay\":\"INITIALS\"}"))
                        .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString())
                .get("id").asText();

        settings(tenant, id, TOKEN).andExpect(status().isOk())
                .andExpect(jsonPath("$.candidateNameDisplay").value("INITIALS"));
        settings(UUID.randomUUID(), id, TOKEN).andExpect(status().isNotFound());
        settings(tenant, UUID.randomUUID().toString(), TOKEN).andExpect(status().isNotFound());
        settings(tenant, id, null).andExpect(status().is4xxClientError());
        settings(tenant, id, "Bearer wrong").andExpect(status().is4xxClientError());
    }
}
