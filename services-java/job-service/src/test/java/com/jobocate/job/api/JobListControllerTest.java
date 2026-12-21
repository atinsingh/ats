package com.jobocate.job.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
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
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;

@AutoConfigureMockMvc
class JobListControllerTest extends IntegrationTestBase {

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate jdbc;

    private String draft(UUID tenant, String title) throws Exception {
        CreateJobRequest req =
                new CreateJobRequest(
                        title, null, "A description", null, null, "FULL_TIME", null, null, null,
                        null, null, null, null, null, null, null, null, null, List.of());
        String body =
                mvc.perform(
                                post("/api/v1/jobs")
                                        .header(
                                                TenantIdentityFilter.DEV_TENANT_HEADER,
                                                tenant.toString())
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(json.writeValueAsBytes(req)))
                        .andExpect(status().isCreated())
                        .andReturn()
                        .getResponse()
                        .getContentAsString();
        return json.readTree(body).get("id").asText();
    }

    private void act(UUID tenant, String id, String action) throws Exception {
        mvc.perform(
                        post("/api/v1/jobs/{id}/" + action, id)
                                .header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString()))
                .andExpect(status().isOk());
    }

    /** One draft, one published and one closed job, created in that order. */
    private String[] seed(UUID tenant) throws Exception {
        String draft = draft(tenant, "Draft role");
        String published = draft(tenant, "Published role");
        act(tenant, published, "publish");
        String closed = draft(tenant, "Closed role");
        act(tenant, closed, "publish");
        act(tenant, closed, "close");
        return new String[] {draft, published, closed};
    }

    @Test
    void withNoStatusListsEveryStatusNewestFirst() throws Exception {
        UUID tenant = UUID.randomUUID();
        String[] ids = seed(tenant);

        mvc.perform(get("/api/v1/jobs").header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(3))
                .andExpect(jsonPath("$[0].id").value(ids[2]))
                .andExpect(jsonPath("$[1].id").value(ids[1]))
                .andExpect(jsonPath("$[2].id").value(ids[0]));
    }

    @Test
    void eachStatusFiltersTheList() throws Exception {
        UUID tenant = UUID.randomUUID();
        String[] ids = seed(tenant);
        String[][] cases = {{"DRAFT", ids[0]}, {"PUBLISHED", ids[1]}, {"CLOSED", ids[2]}};
        for (String[] c : cases) {
            mvc.perform(
                            get("/api/v1/jobs")
                                    .param("status", c[0])
                                    .header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString()))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.length()").value(1))
                    .andExpect(jsonPath("$[0].id").value(c[1]))
                    .andExpect(jsonPath("$[0].status").value(c[0]));
        }
        mvc.perform(
                        get("/api/v1/jobs")
                                .param("status", "ARCHIVED")
                                .header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void anotherTenantSeesNoneOfThem() throws Exception {
        seed(UUID.randomUUID());

        mvc.perform(
                        get("/api/v1/jobs")
                                .header(
                                        TenantIdentityFilter.DEV_TENANT_HEADER,
                                        UUID.randomUUID().toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void anUnknownStatusIsA400() throws Exception {
        mvc.perform(
                        get("/api/v1/jobs")
                                .param("status", "OPEN")
                                .header(
                                        TenantIdentityFilter.DEV_TENANT_HEADER,
                                        UUID.randomUUID().toString()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_FAILED"));
    }

    @Test
    void theLimitStaysCappedAt100() throws Exception {
        UUID tenant = UUID.randomUUID();
        for (int i = 0; i < 101; i++) {
            draft(tenant, "Role " + i);
        }
        mvc.perform(
                        get("/api/v1/jobs")
                                .param("limit", "500")
                                .header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(100));
    }

    private void expectTitles(UUID tenant, String param, String value, String... titles)
            throws Exception {
        mvc.perform(
                        get("/api/v1/jobs")
                                .param(param, value)
                                .header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[*].title").value(org.hamcrest.Matchers.contains(titles)));
    }

    @Test
    void everyWordMustMatchTheTitlePlaceOrClient() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID other = UUID.randomUUID();
        String java = draft(tenant, "Senior Java Developer");
        String nurse = draft(tenant, "Nurse 100%");
        draft(other, "Java Developer elsewhere");
        UUID client = UUID.randomUUID();
        UUID foreign = UUID.randomUUID();
        jdbc.update(
                "INSERT INTO clients (id, tenant_id, name) VALUES (?, ?, 'Northwind Bank')",
                client, tenant);
        jdbc.update(
                "INSERT INTO clients (id, tenant_id, name) VALUES (?, ?, 'Secret Corp')",
                foreign, other);
        jdbc.update(
                "UPDATE jobs SET location_city = 'Toronto', organization_id = ? WHERE id = ?",
                client, UUID.fromString(java));
        jdbc.update(
                "UPDATE jobs SET organization_id = ? WHERE id = ?",
                foreign, UUID.fromString(nurse));

        expectTitles(tenant, "q", " java TORONTO ", "Senior Java Developer");
        expectTitles(tenant, "q", "northwind", "Senior Java Developer");
        expectTitles(tenant, "q", "100%", "Nurse 100%");
        // Wildcards are ordinary characters, and another firm's client name finds nothing.
        for (String none : new String[] {"java hamilton", "j_va", "secret"}) {
            mvc.perform(
                            get("/api/v1/jobs")
                                    .param("q", none)
                                    .header(
                                            TenantIdentityFilter.DEV_TENANT_HEADER,
                                            tenant.toString()))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.length()").value(0));
        }
        expectTitles(tenant, "ids", nurse, "Nurse 100%");
    }

    private UUID client(UUID tenant, String name) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO clients (id, tenant_id, name) VALUES (?, ?, ?)", id, tenant, name);
        return id;
    }

    private org.springframework.test.web.servlet.ResultActions setClient(
            UUID tenant, String job, UUID client) throws Exception {
        return mvc.perform(
                patch("/api/v1/jobs/{id}", job)
                        .header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"organizationId\":\"" + client + "\"}"));
    }

    @Test
    void aJobCanBeGivenAClientOfTheSameFirmOnly() throws Exception {
        UUID tenant = UUID.randomUUID();
        String job = draft(tenant, "Nurse");
        UUID acme = client(tenant, "Acme");
        setClient(tenant, job, acme)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.organizationId").value(acme.toString()));
        setClient(tenant, job, client(UUID.randomUUID(), "Other firm's client"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("CLIENT_NOT_FOUND"));
    }

    @Test
    void aCandidateNeverLearnsWhichClientAJobIsFor() throws Exception {
        UUID tenant = UUID.randomUUID();
        String job = draft(tenant, "Nurse");
        setClient(tenant, job, client(tenant, "Northwind Bank")).andExpect(status().isOk());
        mvc.perform(
                        get("/api/v1/jobs/{id}", job)
                                .header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                                .header(TenantIdentityFilter.DEV_ROLES_HEADER, "CANDIDATE"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.organizationId").isEmpty());
        mvc.perform(
                        get("/api/v1/jobs")
                                .param("q", "northwind")
                                .header(TenantIdentityFilter.DEV_TENANT_HEADER, tenant.toString())
                                .header(TenantIdentityFilter.DEV_ROLES_HEADER, "CANDIDATE"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
    }
}
