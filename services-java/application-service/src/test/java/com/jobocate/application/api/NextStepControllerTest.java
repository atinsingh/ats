package com.jobocate.application.api;

import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.IntegrationTestBase;
import com.jobocate.application.application.CandidateErasureService;
import com.jobocate.platform.security.TenantIdentityFilter;
import java.time.LocalDate;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@AutoConfigureMockMvc
class NextStepControllerTest extends IntegrationTestBase {

    private static final String URL = "/api/v1/next-steps";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired CandidateErasureService erasure;

    private final UUID firm = UUID.randomUUID();
    private final UUID riley = UUID.randomUUID();
    private final UUID sam = UUID.randomUUID();
    private final UUID person = UUID.randomUUID();
    private final LocalDate today = LocalDate.now();

    private ResultActions as(UUID tenant, UUID user, String role, MockHttpServletRequestBuilder req) throws Exception {
        return mvc.perform(req.header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                .header(TenantIdentityFilter.DEV_USER_HEADER, user.toString())
                .header(TenantIdentityFilter.DEV_ROLES_HEADER, role).contentType(MediaType.APPLICATION_JSON));
    }

    private ResultActions add(UUID user, String body, LocalDate due) throws Exception {
        return as(firm, user, "RECRUITER", post(URL).content("{\"subjectType\":\"CANDIDATE\",\"subjectId\":\"" + person
                + "\",\"body\":\"" + body + "\"" + (due == null ? "" : ",\"dueOn\":\"" + due + "\"") + "}"));
    }

    private String added(UUID user, String body, LocalDate due) throws Exception {
        return json.readTree(add(user, body, due).andExpect(status().isCreated()).andReturn().getResponse()
                .getContentAsString()).get("id").asText();
    }

    private ResultActions mine(UUID user) throws Exception {
        return as(firm, user, "RECRUITER", get(URL + "/mine").param("until", today.toString())).andExpect(status().isOk());
    }

    private ResultActions about(UUID tenant, UUID user) throws Exception {
        return as(tenant, user, "RECRUITER",
                get(URL).param("subjectType", "CANDIDATE").param("subjectId", person.toString())).andExpect(status().isOk());
    }

    private ResultActions handOver(UUID user, String role, UUID from, UUID to) throws Exception {
        return as(firm, user, role,
                post(URL + "/handover").content("{\"fromUserId\":\"" + from + "\",\"toUserId\":\"" + to + "\"}"));
    }

    @Test
    void aStepNeedsWordsAndADateThatHasNotPassed() throws Exception {
        add(riley, " ", today).andExpect(status().isBadRequest());
        add(riley, "Call", null).andExpect(status().isBadRequest());
        add(riley, "x".repeat(201), today).andExpect(status().isBadRequest());
        add(riley, "Call", today.minusDays(3)).andExpect(status().isBadRequest());
        add(riley, "Call about the start date", today).andExpect(status().isCreated())
                .andExpect(jsonPath("$.dueOn").value(today.toString()))
                .andExpect(jsonPath("$.ownerUserId").value(riley.toString()));
    }

    @Test
    void myListHoldsWhatIsDueAndCountsTheRest() throws Exception {
        added(riley, "Today", today);
        added(riley, "Next week", today.plusDays(7));
        added(sam, "Someone else's", today);
        mine(riley).andExpect(jsonPath("$.due", hasSize(1))).andExpect(jsonPath("$.due[0].body").value("Today"))
                .andExpect(jsonPath("$.later").value(1));
        about(firm, riley).andExpect(jsonPath("$", hasSize(3)));
    }

    @Test
    void doneKeepsWhoFinishedItAndCanBeUndone() throws Exception {
        String id = added(riley, "Send the JD", today);
        as(firm, sam, "RECRUITER", post(URL + "/" + id + "/done")).andExpect(status().isOk())
                .andExpect(jsonPath("$.doneAt").isNotEmpty()).andExpect(jsonPath("$.doneBy").value(sam.toString()));
        mine(riley).andExpect(jsonPath("$.due", hasSize(0)));
        as(firm, riley, "RECRUITER", post(URL + "/" + id + "/move").content("{\"dueOn\":\"" + today + "\"}"))
                .andExpect(status().isNotFound());
        as(firm, riley, "RECRUITER", post(URL + "/" + id + "/reopen")).andExpect(status().isOk())
                .andExpect(jsonPath("$.doneAt").isEmpty());
        as(firm, riley, "RECRUITER", post(URL + "/" + id + "/move").content("{\"dueOn\":\"" + today.plusDays(2) + "\"}"))
                .andExpect(status().isOk());
        mine(riley).andExpect(jsonPath("$.due", hasSize(0))).andExpect(jsonPath("$.later").value(1));
    }

    @Test
    void openStepsMoveToAColleagueAndOnlyAnAdminMovesSomeoneElses() throws Exception {
        added(riley, "One", today);
        added(riley, "Two", today.plusDays(1));
        String done = added(riley, "Finished", today);
        as(firm, riley, "RECRUITER", post(URL + "/" + done + "/done")).andExpect(status().isOk());

        handOver(sam, "RECRUITER", riley, sam).andExpect(status().isForbidden());
        handOver(riley, "RECRUITER", riley, riley).andExpect(status().isBadRequest());
        as(firm, sam, "RECRUITER", get(URL + "/holders")).andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].userId").value(riley.toString())).andExpect(jsonPath("$[0].openSteps").value(2));
        handOver(sam, "TENANT_ADMIN", riley, sam).andExpect(status().isOk()).andExpect(jsonPath("$.moved").value(2));
        mine(riley).andExpect(jsonPath("$.due", hasSize(0))).andExpect(jsonPath("$.later").value(0));
        mine(sam).andExpect(jsonPath("$.due", hasSize(1))).andExpect(jsonPath("$.later").value(1));
        handOver(sam, "RECRUITER", sam, riley).andExpect(status().isOk()).andExpect(jsonPath("$.moved").value(2));
    }

    @Test
    void anotherFirmAndOtherRolesSeeAndChangeNothing() throws Exception {
        String id = added(riley, "Private", today);
        UUID other = UUID.randomUUID();
        about(other, sam).andExpect(jsonPath("$", hasSize(0)));
        as(other, sam, "TENANT_ADMIN", post(URL + "/" + id + "/done")).andExpect(status().isNotFound());
        as(other, sam, "TENANT_ADMIN", post(URL + "/" + id + "/move").content("{\"dueOn\":\"" + today + "\"}"))
                .andExpect(status().isNotFound());
        as(other, sam, "TENANT_ADMIN", get(URL + "/holders")).andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(0)));
        as(other, sam, "TENANT_ADMIN", post(URL + "/handover").content("{\"fromUserId\":\"" + riley + "\",\"toUserId\":\"" + sam + "\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.moved").value(0));
        for (String role : new String[] {"CANDIDATE", "HIRING_MANAGER"}) {
            as(firm, riley, role, get(URL + "/mine").param("until", today.toString())).andExpect(status().isForbidden());
        }
        mine(riley).andExpect(jsonPath("$.due", hasSize(1)));
    }

    @Test
    void erasingAPersonRemovesTheirSteps() throws Exception {
        added(riley, "Call after the operation", today);
        erasure.erase(firm, person);
        about(firm, riley).andExpect(jsonPath("$", hasSize(0)));
        mine(riley).andExpect(jsonPath("$.due", hasSize(0)));
    }
}
