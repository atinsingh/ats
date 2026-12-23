package com.jobocate.atscore.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jobocate.atscore.IntegrationTestBase;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/** IATS-271: a client's shortlist link shows the name of the firm that made it, read per tenant. */
@AutoConfigureMockMvc
class InternalTenantControllerTest extends IntegrationTestBase {

    private static final String TOKEN = "Bearer jobocate-internal-dev-token";

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;

    private ResultActions profile(UUID tenant, String token) throws Exception {
        var req = get("/internal/v1/tenants/current").header("X-Jobocate-Tenant-Id", tenant.toString());
        return mvc.perform(token == null ? req : req.header("Authorization", token));
    }

    @Test
    void givesTheCallersOwnFirmNameOnlyToTheInternalCaller() throws Exception {
        UUID firm = UUID.randomUUID();
        db.update("INSERT INTO tenants (id, slug, display_name, status) VALUES (?, ?, 'Harbour Staffing', 'ACTIVE')",
                firm, "harbour-" + firm);
        profile(firm, TOKEN).andExpect(status().isOk())
                .andExpect(jsonPath("$.displayName").value("Harbour Staffing"))
                .andExpect(jsonPath("$.billingEmail").doesNotExist());
        profile(UUID.randomUUID(), TOKEN).andExpect(status().isNotFound());
        profile(firm, null).andExpect(status().is4xxClientError());
        profile(firm, "Bearer wrong").andExpect(status().is4xxClientError());
    }
}
