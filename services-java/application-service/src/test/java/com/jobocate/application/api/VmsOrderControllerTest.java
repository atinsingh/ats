package com.jobocate.application.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.IntegrationTestBase;
import com.jobocate.application.api.ApplicationController.CreateApplicationRequest;
import com.jobocate.platform.security.TenantIdentityFilter;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** IATS-247: VMS requisitions and the program rules checked before a submittal goes out. */
@AutoConfigureMockMvc
class VmsOrderControllerTest extends IntegrationTestBase {

    static final String USER = "33333333-3333-3333-3333-333333333301";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;

    private MockHttpServletRequestBuilder as(MockHttpServletRequestBuilder req, UUID tenant) {
        return req.header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString()).header("X-Jobocate-User-Id", USER);
    }

    private ResultActions order(UUID tenant, Map<String, Object> body) throws Exception {
        return mvc.perform(as(post("/api/v1/vms-orders"), tenant)
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(body)));
    }

    private Map<String, Object> req(UUID job, String ext) {
        Map<String, Object> m = new HashMap<>();
        m.put("vms", "beeline");
        m.put("program", "Woodgrove Bank");
        m.put("externalId", ext);
        m.put("jobId", job);
        m.put("title", "Data Analyst");
        m.put("billRateMax", 85);
        m.put("positions", 2);
        m.put("submittalLimit", 2);
        m.put("dueAt", Instant.now().plus(6, ChronoUnit.HOURS).toString());
        return m;
    }

    private ResultActions submit(UUID tenant, UUID job, String billRate) throws Exception {
        String app = json.readTree(mvc.perform(as(post("/api/v1/applications"), tenant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(new CreateApplicationRequest(job, UUID.randomUUID(), null, null))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).get("id").asText();
        return mvc.perform(as(post("/api/v1/submittals"), tenant)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"applicationId\":\"" + app + "\",\"billRate\":" + billRate + "}"));
    }

    @Test
    void theProgramsRulesAreCheckedBeforeASubmittalGoesOut() throws Exception {
        UUID t = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        String id = json.readTree(order(t, req(job, "REQ-1001"))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.vms").value("BEELINE"))
                        .andExpect(jsonPath("$.dueSoon").value(true))
                        .andExpect(jsonPath("$.slotsLeft").value(2))
                        .andReturn().getResponse().getContentAsString()).get("id").asText();

        // The same requisition again updates the one row.
        Map<String, Object> again = req(job, "REQ-1001");
        again.put("title", "Senior Data Analyst");
        order(t, again).andExpect(status().isOk()).andExpect(jsonPath("$.id").value(id));

        submit(t, job, "90").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VMS_RATE_ABOVE_CAP"));
        submit(t, job, "85").andExpect(status().isCreated());
        submit(t, job, "80").andExpect(status().isCreated());
        submit(t, job, "80").andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("VMS_SUBMITTAL_LIMIT"));

        mvc.perform(as(get("/api/v1/vms-orders/{id}", id), t))
                .andExpect(jsonPath("$.title").value("Senior Data Analyst"))
                .andExpect(jsonPath("$.submitted").value(2))
                .andExpect(jsonPath("$.slotsLeft").value(0));

        mvc.perform(as(post("/api/v1/vms-orders/{id}/close", id), t)).andExpect(status().isOk());
        mvc.perform(as(get("/api/v1/vms-orders"), t)).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(as(get("/api/v1/vms-orders?includeClosed=true"), t)).andExpect(jsonPath("$.length()").value(1));
    }

    @Test
    void pastTheDueDateNothingGoesOut() throws Exception {
        UUID t = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        Map<String, Object> late = req(job, "FG-77");
        late.put("vms", "FIELDGLASS");
        late.put("dueAt", Instant.now().minus(1, ChronoUnit.HOURS).toString());
        order(t, late).andExpect(jsonPath("$.pastDue").value(true));
        submit(t, job, "70").andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("VMS_ORDER_CLOSED"));
    }

    @Test
    void jobsWithoutAVmsOrderAreNotChecked() throws Exception {
        submit(UUID.randomUUID(), UUID.randomUUID(), "500").andExpect(status().isCreated());
    }

    @Test
    void ordersStayInsideTheirFirmAndAreValidated() throws Exception {
        UUID t = UUID.randomUUID();
        String id = json.readTree(order(t, req(UUID.randomUUID(), "V-1")).andReturn().getResponse().getContentAsString())
                .get("id").asText();
        mvc.perform(as(get("/api/v1/vms-orders/{id}", id), UUID.randomUUID())).andExpect(status().isNotFound());
        Map<String, Object> bad = req(null, "V-2");
        bad.put("vms", "OTHER");
        order(t, bad).andExpect(status().isBadRequest());
        Map<String, Object> noTitle = req(null, "V-3");
        noTitle.put("title", " ");
        order(t, noTitle).andExpect(status().isBadRequest());
    }
}
