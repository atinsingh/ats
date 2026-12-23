package com.jobocate.application.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jobocate.application.IntegrationTestBase;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;

/** IATS-232: a person's application data for an access request, and their pipeline activity. */
@AutoConfigureMockMvc
class InternalCandidateDataControllerTest extends IntegrationTestBase {

    private static final String TOKEN = "jobocate-internal-dev-token";

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;

    private UUID application(UUID tenant, UUID candidate, String status, String letter) {
        UUID id = UUID.randomUUID();
        db.update("INSERT INTO applications (id, tenant_id, job_id, candidate_profile_id, status, cover_letter_text) VALUES (?, ?, ?, ?, ?, ?)",
                id, tenant, UUID.randomUUID(), candidate, status, letter);
        return id;
    }

    @Test
    void exportsOnlyThisFirmsDataAndCountsOpenApplications() throws Exception {
        UUID tenant = UUID.randomUUID(), other = UUID.randomUUID(), person = UUID.randomUUID();
        application(tenant, person, "APPLIED", "Dear team");
        application(tenant, person, "REJECTED", "Second try");
        application(other, person, "APPLIED", "Other firm");

        mvc.perform(get("/internal/v1/candidates/{c}/personal-data", person)
                        .header("Authorization", "Bearer " + TOKEN)
                        .header("X-Jobocate-Tenant-Id", tenant.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.applications.length()").value(2))
                .andExpect(jsonPath("$.applications[?(@.cover_letter_text == 'Other firm')]").isEmpty())
                .andExpect(jsonPath("$.scorecards").isArray())
                .andExpect(jsonPath("$.backgroundChecks").isArray());

        mvc.perform(get("/internal/v1/candidates/{c}/activity", person)
                        .header("Authorization", "Bearer " + TOKEN)
                        .header("X-Jobocate-Tenant-Id", tenant.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.openApplications").value(1))
                .andExpect(jsonPath("$.lastActivityAt").isNotEmpty());
    }

    private void step(UUID tenant, String about, UUID subject, String body) {
        db.update("INSERT INTO next_steps (id, tenant_id, subject_type, subject_id, body, due_on, owner_user_id, created_by) "
                        + "VALUES (?, ?, ?, ?, ?, current_date, ?, ?)",
                UUID.randomUUID(), tenant, about, subject, body, UUID.randomUUID(), UUID.randomUUID());
    }

    /** What erasure removes about a person, an access request must show them. */
    @Test
    void exportsTheNextStepsWrittenAboutThePersonAndNobodyElse() throws Exception {
        UUID tenant = UUID.randomUUID(), person = UUID.randomUUID();
        step(tenant, "CANDIDATE", person, "Call after the operation");
        step(tenant, "CANDIDATE", UUID.randomUUID(), "Someone else");
        step(tenant, "CLIENT", person, "A client");
        step(UUID.randomUUID(), "CANDIDATE", person, "Other firm");

        mvc.perform(get("/internal/v1/candidates/{c}/personal-data", person)
                        .header("Authorization", "Bearer " + TOKEN)
                        .header("X-Jobocate-Tenant-Id", tenant.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.nextSteps.length()").value(1))
                .andExpect(jsonPath("$.nextSteps[0].body").value("Call after the operation"));
    }

    @Test
    void needsTheInternalToken() throws Exception {
        mvc.perform(get("/internal/v1/candidates/{c}/activity", UUID.randomUUID())
                        .header("X-Jobocate-Tenant-Id", UUID.randomUUID().toString()))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void theExportIncludesTheMailAndDecisionsOnThePersonsSubmittals() throws Exception {
        UUID tenant = UUID.randomUUID(), person = UUID.randomUUID();
        UUID app = application(tenant, person, "APPLIED", null);
        UUID sub = UUID.randomUUID();
        db.update("INSERT INTO submittals (id, tenant_id, application_id, job_id, candidate_profile_id)"
                + " SELECT ?, tenant_id, id, job_id, candidate_profile_id FROM applications WHERE id = ?", sub, app);
        UUID thread = UUID.randomUUID();
        db.update("INSERT INTO mail_threads (id, tenant_id, submittal_id, token_hash, token_enc, sender_user_id, client_email, client_name,"
                + " subject, last_outbound_at) VALUES (?, ?, ?, ?, 'v2:x:y', ?, 'dana@client.example', 'Dana', 'One person for you', now())",
                thread, tenant, sub, UUID.randomUUID().toString().replace("-", ""), UUID.randomUUID());
        db.update("INSERT INTO mail_messages (id, tenant_id, thread_id, submittal_id, direction, route, from_address, subject, body_text,"
                + " at, proposal_status, delivery_status) VALUES (?, ?, ?, ?, 'OUTBOUND', 'OUTBOUND', 'sam@reply.firm.example',"
                + " 'One person for you', 'Hello Dana', now(), 'NONE', 'SENT')", UUID.randomUUID(), tenant, thread, sub);
        db.update("INSERT INTO submittal_decisions (id, tenant_id, submittal_id, decision, channel, received_at, note)"
                + " VALUES (?, ?, ?, 'INTERVIEW', 'thread_reply', now(), 'Tuesday works')", UUID.randomUUID(), tenant, sub);

        mvc.perform(get("/internal/v1/candidates/{c}/personal-data", person)
                        .header("Authorization", "Bearer " + TOKEN)
                        .header("X-Jobocate-Tenant-Id", tenant.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mailThreads.length()").value(1))
                .andExpect(jsonPath("$.mailThreads[0].clientEmail").value("dana@client.example"))
                .andExpect(jsonPath("$.mailThreads[0].subject").value("One person for you"))
                .andExpect(jsonPath("$.mailMessages.length()").value(1))
                .andExpect(jsonPath("$.mailMessages[0].direction").value("OUTBOUND"))
                .andExpect(jsonPath("$.mailMessages[0].deliveryStatus").value("SENT"))
                .andExpect(jsonPath("$.mailMessages[0].bodyText").value("Hello Dana"))
                .andExpect(jsonPath("$.submittalDecisions[0].decision").value("INTERVIEW"))
                .andExpect(jsonPath("$.submittalDecisions[0].note").value("Tuesday works"));
        // Another firm's export of the same person sees none of it.
        mvc.perform(get("/internal/v1/candidates/{c}/personal-data", person)
                        .header("Authorization", "Bearer " + TOKEN)
                        .header("X-Jobocate-Tenant-Id", UUID.randomUUID().toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mailMessages.length()").value(0));
    }
}
