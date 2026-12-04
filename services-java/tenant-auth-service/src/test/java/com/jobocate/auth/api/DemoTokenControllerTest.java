package com.jobocate.auth.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jobocate.auth.IntegrationTestBase;
import com.jobocate.platform.security.HostedEnvironmentGuard;
import java.util.UUID;
import org.hamcrest.Matchers;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

/** IATS-218: the demo token issuer signs tokens for any firm, so it only works on a local machine. */
@AutoConfigureMockMvc
class DemoTokenControllerTest extends IntegrationTestBase {

    @Autowired MockMvc mvc;

    private final String body = "{\"tenantId\":\"" + UUID.randomUUID() + "\",\"subject\":\"" + UUID.randomUUID() + "\"}";

    @AfterEach
    void clear() {
        System.clearProperty(HostedEnvironmentGuard.PROPERTY);
    }

    @Test
    void issuesATokenOnALocalMachine() throws Exception {
        mvc.perform(post("/api/auth/demo-token").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.access_token").value(Matchers.not(Matchers.emptyString())));
    }

    @Test
    void issuesNothingInAHostedEnvironment() throws Exception {
        System.setProperty(HostedEnvironmentGuard.PROPERTY, "staging");
        mvc.perform(post("/api/auth/demo-token").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isNotFound())
                .andExpect(content().string(Matchers.not(Matchers.containsString("access_token"))));
    }
}
