package com.jobocate.job.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.job.IntegrationTestBase;
import com.jobocate.job.api.JobController.CreateJobRequest;
import com.jobocate.platform.security.TenantIdentityFilter;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

/** IATS-241: the job read returns what the job order check needs, such as minimum years. */
@AutoConfigureMockMvc
class JobOrderFieldsTest extends IntegrationTestBase {

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;

    @Test
    void jobReadReturnsYearsQualificationsAndLocationParts() throws Exception {
        UUID tenant = UUID.randomUUID();
        CreateJobRequest req = new CreateJobRequest(
                "Senior Java Developer", null, "A description", "Build services", "Java 21, Spring",
                "CONTRACT", "HYBRID", 5, 8, null, null, "CAD", "Toronto, ON", "Toronto", "ON", "CA",
                null, null, List.of("Java"));
        String id = json.readTree(mvc.perform(post("/api/v1/jobs")
                                .header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(json.writeValueAsBytes(req)))
                        .andExpect(status().isCreated())
                        .andExpect(jsonPath("$.experienceMinYears").value(5))
                        .andReturn().getResponse().getContentAsString())
                .get("id").asText();

        mvc.perform(get("/api/v1/jobs/{id}", id).header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.experienceMinYears").value(5))
                .andExpect(jsonPath("$.experienceMaxYears").value(8))
                .andExpect(jsonPath("$.qualifications").value("Java 21, Spring"))
                .andExpect(jsonPath("$.responsibilities").value("Build services"))
                .andExpect(jsonPath("$.locationCity").value("Toronto"))
                .andExpect(jsonPath("$.locationCountry").value("CA"));
    }
}
