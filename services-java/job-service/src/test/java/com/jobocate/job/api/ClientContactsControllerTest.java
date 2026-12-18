package com.jobocate.job.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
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

/** IATS-259: client contacts and the PIC who gave each requisition. */
@AutoConfigureMockMvc
class ClientContactsControllerTest extends IntegrationTestBase {

    private static final String TENANT = TenantIdentityFilter.DEV_TENANT_HEADER;

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;

    private String id(String res) throws Exception {
        return json.readTree(res).get("id").asText();
    }

    private String client(UUID tenant, String name) throws Exception {
        return id(mvc.perform(post("/api/v1/clients").header(TENANT, tenant.toString())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"name\":\"" + name + "\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
    }

    private String contact(UUID tenant, String clientId, String body) throws Exception {
        return id(mvc.perform(post("/api/v1/clients/{c}/contacts", clientId).header(TENANT, tenant.toString())
                                .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
    }

    private String job(UUID tenant, String clientId) throws Exception {
        CreateJobRequest req = new CreateJobRequest(
                "Role", null, "A description", null, null, "FULL_TIME", null, null, null,
                null, null, null, null, null, null, null,
                clientId == null ? null : UUID.fromString(clientId), null, List.of());
        return id(mvc.perform(post("/api/v1/jobs").header(TENANT, tenant.toString())
                                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(req)))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
    }

    @Test
    void recordsWhoGaveTheRequisitionAndListsItOnTheContact() throws Exception {
        UUID tenant = UUID.randomUUID();
        String acme = client(tenant, "Acme");
        String pic = contact(tenant, acme,
                "{\"fullName\":\"Dana Lee\",\"title\":\"Director, Engineering\",\"email\":\"dana@acme.test\",\"primary\":true}");
        String job = job(tenant, acme);

        mvc.perform(put("/api/v1/jobs/{j}/requested-by", job).header(TENANT, tenant.toString())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"contactId\":\"" + pic + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.contact.fullName").value("Dana Lee"));

        mvc.perform(get("/api/v1/clients/{c}/contacts", acme).header(TENANT, tenant.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].primary").value(true))
                .andExpect(jsonPath("$[0].role").value("HIRING_MANAGER"))
                .andExpect(jsonPath("$[0].requisitions.length()").value(1))
                .andExpect(jsonPath("$[0].requisitions[0].jobId").value(job));
    }

    @Test
    void aContactFromAnotherClientCannotBeThePic() throws Exception {
        UUID tenant = UUID.randomUUID();
        String acme = client(tenant, "Acme");
        String globex = client(tenant, "Globex");
        String other = contact(tenant, globex, "{\"fullName\":\"Sam Roe\"}");
        String job = job(tenant, acme);

        mvc.perform(put("/api/v1/jobs/{j}/requested-by", job).header(TENANT, tenant.toString())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"contactId\":\"" + other + "\"}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void aJobWithNoClientTakesThePicsClient() throws Exception {
        UUID tenant = UUID.randomUUID();
        String acme = client(tenant, "Acme");
        String pic = contact(tenant, acme, "{\"fullName\":\"Dana Lee\"}");
        String job = job(tenant, null);

        mvc.perform(put("/api/v1/jobs/{j}/requested-by", job).header(TENANT, tenant.toString())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"contactId\":\"" + pic + "\"}"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/jobs/{j}", job).header(TENANT, tenant.toString()))
                .andExpect(jsonPath("$.organizationId").value(acme));
    }

    @Test
    void contactsAndPicsStayInsideTheirFirm() throws Exception {
        UUID tenant = UUID.randomUUID();
        UUID otherFirm = UUID.randomUUID();
        String acme = client(tenant, "Acme");
        String pic = contact(tenant, acme, "{\"fullName\":\"Dana Lee\"}");
        String theirJob = job(otherFirm, null);

        mvc.perform(get("/api/v1/clients/{c}/contacts", acme).header(TENANT, otherFirm.toString()))
                .andExpect(status().isNotFound());
        mvc.perform(put("/api/v1/jobs/{j}/requested-by", theirJob).header(TENANT, otherFirm.toString())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"contactId\":\"" + pic + "\"}"))
                .andExpect(status().isNotFound());
    }

    @Test
    void onlyOnePrimaryContactPerClient() throws Exception {
        UUID tenant = UUID.randomUUID();
        String acme = client(tenant, "Acme");
        String a = contact(tenant, acme, "{\"fullName\":\"Ann\",\"primary\":true}");
        String b = contact(tenant, acme, "{\"fullName\":\"Ben\"}");

        mvc.perform(patch("/api/v1/clients/{c}/contacts/{id}", acme, b).header(TENANT, tenant.toString())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"primary\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.primary").value(true));
        mvc.perform(get("/api/v1/clients/{c}/contacts", acme).header(TENANT, tenant.toString()))
                .andExpect(jsonPath("$[0].id").value(b))
                .andExpect(jsonPath("$[1].id").value(a))
                .andExpect(jsonPath("$[1].primary").value(false));
    }

    @Test
    void badInputIsRejected() throws Exception {
        UUID tenant = UUID.randomUUID();
        String acme = client(tenant, "Acme");
        for (String body : List.of("{\"fullName\":\" \"}", "{\"fullName\":\"A\",\"email\":\"nope\"}",
                "{\"fullName\":\"A\",\"role\":\"BOSS\"}")) {
            mvc.perform(post("/api/v1/clients/{c}/contacts", acme).header(TENANT, tenant.toString())
                            .contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isBadRequest());
        }
    }
}
