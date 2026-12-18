package com.jobocate.application.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.IntegrationTestBase;
import com.jobocate.application.api.AiArtifactController.RequestArtifactRequest;
import com.jobocate.application.application.AiArtifactService;
import com.jobocate.application.infrastructure.persistence.AiArtifactKind;
import com.jobocate.application.infrastructure.persistence.AiArtifactSubjectType;
import com.jobocate.platform.security.TenantIdentityFilter;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/** IATS-245: call notes become a draft a person approves; bad notes are refused. */
@AutoConfigureMockMvc
class CallNoteArtifactTest extends IntegrationTestBase {

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;

    private ResultActions send(UUID tenant, Map<String, Object> inputs) throws Exception {
        RequestArtifactRequest req = new RequestArtifactRequest(
                AiArtifactKind.CALL_NOTE,
                AiArtifactSubjectType.CANDIDATE_PROFILE,
                UUID.randomUUID(),
                null, null, null, "v1", "pending", inputs, null);
        return mvc.perform(post("/api/v1/ai-artifacts")
                .header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(req)));
    }

    @Test
    void callNotesAreADraftThatNeedsApproval() throws Exception {
        send(UUID.randomUUID(), Map.of("notes", "Spoke with Lena. Available from 5 Jan. Wants $70/h."))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.kind").value("CALL_NOTE"))
                .andExpect(jsonPath("$.status").value("DRAFT"))
                .andExpect(jsonPath("$.reviewRequired").value(true));
    }

    @Test
    void blankOrOverlongNotesAreRefused() throws Exception {
        UUID tenant = UUID.randomUUID();
        send(tenant, Map.of("notes", "   ")).andExpect(status().isBadRequest());
        send(tenant, Map.of()).andExpect(status().isBadRequest());
        send(tenant, Map.of("notes", "x".repeat(AiArtifactService.MAX_CALL_NOTES + 1)))
                .andExpect(status().isBadRequest());
    }
}
