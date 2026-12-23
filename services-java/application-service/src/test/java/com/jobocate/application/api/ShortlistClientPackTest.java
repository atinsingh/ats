package com.jobocate.application.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.IntegrationTestBase;
import com.jobocate.application.TestClientSettings;
import com.jobocate.application.api.ApplicationController.CreateApplicationRequest;
import com.jobocate.application.application.ClientSettings.NameDisplay;
import com.jobocate.platform.security.TenantIdentityFilter;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * IATS-271: a client-ready shortlist pack. The firm's name and a reply-by date, names as initials
 * when the client asked for that (decided on the server from job-service), interview times with the
 * answer, a "Book the interview" step and a candidate update drafted for review, a reminder the
 * recruiter sends themselves, and how quickly the client usually answers.
 */
@AutoConfigureMockMvc
class ShortlistClientPackTest extends IntegrationTestBase {

    private static final String TENANT = TenantIdentityFilter.DEV_TENANT_HEADER;
    private static final String USER = "33333333-3333-3333-3333-333333333301";
    private static final String INTERNAL = "Bearer jobocate-internal-dev-token";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate db;
    @Autowired com.jobocate.application.application.CandidateErasureService erasure;

    private MockHttpServletRequestBuilder as(MockHttpServletRequestBuilder req, UUID tenant) {
        return req.header(TENANT, tenant.toString()).header("X-Jobocate-User-Id", USER);
    }

    private String sentToClient(UUID tenant, UUID job, UUID client) throws Exception {
        String app = json.readTree(mvc.perform(as(post("/api/v1/applications"), tenant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(new CreateApplicationRequest(job, UUID.randomUUID(), null, null))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).get("id").asText();
        String sub = json.readTree(mvc.perform(as(post("/api/v1/submittals"), tenant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"applicationId\":\"" + app + "\",\"clientId\":\"" + client + "\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).get("id").asText();
        mvc.perform(as(post("/api/v1/submittals/{id}/approve", sub), tenant)).andExpect(status().isOk());
        return sub;
    }

    private ResultActions create(UUID tenant, Map<String, Object> body) throws Exception {
        return mvc.perform(as(post("/api/v1/submittals/shortlists"), tenant)
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(body)));
    }

    private static Map<String, Object> pack(UUID job, UUID client, String sub, String name, String summary) {
        return new HashMap<>(Map.of(
                "jobId", job, "clientId", client, "contactName", "Dana",
                "items", List.of(Map.of("submittalId", sub, "displayName", name, "summary", summary))));
    }

    private static Map<String, Object> pack(UUID job, UUID client, String sub, String name) {
        return pack(job, client, sub, name, "8 years Java");
    }

    private JsonNode made(UUID tenant, Map<String, Object> body) throws Exception {
        return json.readTree(create(tenant, body).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
    }

    private ResultActions lookup(String token) throws Exception {
        return mvc.perform(post("/internal/v1/shortlists/lookup").header("Authorization", INTERNAL)
                .contentType(MediaType.APPLICATION_JSON).content("{\"token\":\"" + token + "\"}"));
    }

    private ResultActions respond(String token, String sub, String decision, String availability) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("token", token, "submittalId", sub, "decision", decision));
        if (availability != null) body.put("availability", availability);
        return mvc.perform(post("/internal/v1/shortlists/respond").header("Authorization", INTERNAL)
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(body)));
    }

    @Test
    void theClientSeesTheFirmTheReplyByDateAndInitialsWhenTheyAskedForThem() throws Exception {
        UUID t = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        TestClientSettings.display(t, client, NameDisplay.INITIALS);
        String sub = sentToClient(t, job, client);

        // The recruiter app asks for full names; the client's own setting wins.
        Map<String, Object> body = pack(job, client, sub, "Dana Carter", "Dana Carter has 8 years of Java. Dana starts Monday.");
        // A firm name in the request is ignored: the firm's own name is read for the tenant.
        body.put("firmName", "Someone Else Staffing");
        body.put("nameDisplay", "FULL");
        JsonNode link = made(t, body);
        Instant replyBy = Instant.parse(link.get("replyBy").asText());
        assertThat(replyBy).isAfter(Instant.now().plus(1, ChronoUnit.DAYS)).isBefore(Instant.now().plus(5, ChronoUnit.DAYS));

        lookup(link.get("token").asText()).andExpect(status().isOk())
                .andExpect(jsonPath("$.firmName").value(TestClientSettings.FIRM))
                .andExpect(jsonPath("$.replyBy").value(link.get("replyBy").asText()))
                .andExpect(jsonPath("$.people[0].name").value("D. C."))
                .andExpect(jsonPath("$.people[0].summary").value("D. C. has 8 years of Java. D. C. starts Monday."))
                // Contact details never reach the client.
                .andExpect(jsonPath("$.people[0].email").doesNotExist())
                .andExpect(jsonPath("$.people[0].phone").doesNotExist());
        assertThat(db.queryForObject("SELECT name_display FROM client_shortlist_links WHERE id = ?::uuid",
                String.class, link.get("id").asText())).isEqualTo("INITIALS");

        // A pack already sent keeps its names when the client changes its mind later.
        TestClientSettings.display(t, client, NameDisplay.FULL);
        lookup(link.get("token").asText()).andExpect(jsonPath("$.people[0].name").value("D. C."));
        String full = made(t, pack(job, client, sub, "Dana Carter")).get("token").asText();
        lookup(full).andExpect(jsonPath("$.people[0].name").value("Dana Carter"))
                .andExpect(jsonPath("$.firmName").value(TestClientSettings.FIRM));
        // The recruiter app may only make it stricter.
        Map<String, Object> stricter = pack(job, client, sub, "Dana Carter");
        stricter.put("nameDisplay", "INITIALS");
        lookup(made(t, stricter).get("token").asText()).andExpect(jsonPath("$.people[0].name").value("D. C."));

        mvc.perform(as(get("/api/v1/submittals/shortlists").param("jobId", job.toString()), t))
                .andExpect(jsonPath("$[2].waitingNames[0]").value("D. C."))
                .andExpect(jsonPath("$[2].nameDisplay").value("INITIALS"))
                .andExpect(jsonPath("$[1].waitingNames[0]").value("Dana Carter"));
    }

    private UUID candidateOf(String sub) {
        return db.queryForObject("SELECT candidate_profile_id FROM submittals WHERE id = ?::uuid", UUID.class, sub);
    }

    @Test
    void initialsComeFromTheNameOnRecordNotTheNameTheBrowserSent() throws Exception {
        UUID t = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        TestClientSettings.display(t, client, NameDisplay.INITIALS);
        String sub = sentToClient(t, job, client);
        TestClientSettings.name(t, candidateOf(sub), "José O’Brien");
        // The browser sent a nickname; the summary uses the real name without its accent.
        String token = made(t, pack(job, client, sub, "Joe", "Jose OBrien, or Joe, is ready. O'Brien has 8 years."))
                .get("token").asText();
        lookup(token).andExpect(jsonPath("$.people[0].name").value("J. O."))
                .andExpect(jsonPath("$.people[0].summary").value("J. O., or J. O., is ready. J. O. has 8 years."));
        assertThat(db.queryForObject("SELECT display_name FROM client_shortlist_items WHERE submittal_id = ?::uuid",
                String.class, sub)).isEqualTo("J. O.");

        // The recruiter's answer to a question is masked the same way before the client reads it.
        mvc.perform(as(post("/api/v1/submittals/shortlists/answers"), t).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"submittalId\":\"" + sub + "\",\"answer\":\"José can start on the 5th\"}"))
                .andExpect(status().isNoContent());
        lookup(token).andExpect(jsonPath("$.people[0].summary").value(containsString("J. O. can start on the 5th")));
        // The name the recruiter typed is masked in answers too, and never shown.
        mvc.perform(as(post("/api/v1/submittals/shortlists/answers"), t).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"submittalId\":\"" + sub + "\",\"answer\":\"Joe prefers mornings\"}"))
                .andExpect(status().isNoContent());
        lookup(token).andExpect(jsonPath("$.people[0].summary").value(containsString("J. O. prefers mornings")))
                .andExpect(jsonPath("$.people[0].maskName").doesNotExist());
    }

    @Test
    void erasingAPlacedPersonLeavesNothingOfThemOnAShortlist() throws Exception {
        UUID t = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        TestClientSettings.display(t, client, NameDisplay.INITIALS);
        String sub = sentToClient(t, job, client);
        UUID person = candidateOf(sub);
        TestClientSettings.name(t, person, "Dana Carter");
        String token = made(t, pack(job, client, sub, "Danny", "Dana is great")).get("token").asText();
        respond(token, sub, "INTERVIEW", "Tue after 2pm").andExpect(status().isOk());
        // Placed, so the submittal itself is kept for the placement record.
        db.update(
                """
                INSERT INTO placements (id, tenant_id, application_id, job_id, candidate_profile_id, start_date, end_date, bill_rate, pay_rate)
                SELECT gen_random_uuid(), tenant_id, application_id, job_id, candidate_profile_id, current_date, current_date + 90, 95, 70
                  FROM submittals WHERE id = ?::uuid
                """, sub);

        erasure.erase(t, person);

        assertThat(db.queryForObject("SELECT count(*) FROM submittals WHERE id = ?::uuid", Long.class, sub)).isEqualTo(1);
        assertThat(db.queryForObject("SELECT count(*) FROM client_shortlist_items WHERE tenant_id = ?::uuid", Long.class, t.toString()))
                .isZero();
        assertThat(db.queryForObject("SELECT client_availability FROM submittals WHERE id = ?::uuid", String.class, sub)).isNull();
        assertThat(db.queryForObject("SELECT latest_note FROM submittals WHERE id = ?::uuid", String.class, sub)).isNull();
        assertThat(db.queryForObject("SELECT count(*) FROM next_steps WHERE tenant_id = ?::uuid", Long.class, t.toString())).isZero();
        lookup(token).andExpect(status().isOk()).andExpect(jsonPath("$.people.length()").value(0));
    }

    @Test
    void anInitialsOnlyLinkIsRefusedWhenTheNameCannotBeMaskedReliably() throws Exception {
        UUID t = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        TestClientSettings.display(t, client, NameDisplay.INITIALS);
        String sub = sentToClient(t, job, client);
        TestClientSettings.name(t, candidateOf(sub), "J.");
        create(t, pack(job, client, sub, "J.")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.message").value(containsString("initials only")));
        assertThat(db.queryForObject("SELECT count(*) FROM client_shortlist_links WHERE tenant_id = ?::uuid",
                Long.class, t.toString())).isZero();
    }

    @Test
    void contactDetailsAreRefusedInTheNameAndAcrossTheNameAndSummary() throws Exception {
        UUID t = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        String sub = sentToClient(t, job, client);
        create(t, pack(job, client, sub, "Sam sam.l@example.test", "8 years")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.message").value(containsString("contact details")));
        create(t, pack(job, client, sub, "Sam 416 555", "0199 is her cell")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.message").value(containsString("contact details")));

        // An answer that finishes a number started in the summary already shared.
        made(t, pack(job, client, sub, "Sam L.", "Ask about 416 555"));
        mvc.perform(as(post("/api/v1/submittals/shortlists/answers"), t).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"submittalId\":\"" + sub + "\",\"answer\":\"0199 works\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.message").value(containsString("contact details")));
    }

    @Test
    void noLinkIsMadeWhenJobServiceCannotSayHowTheClientWantsNamesShown() throws Exception {
        UUID t = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        String sub = sentToClient(t, job, client);
        TestClientSettings.unreachable(client);
        create(t, pack(job, client, sub, "Dana Carter"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.error.code").value("CLIENT_SETTINGS_UNAVAILABLE"));
        assertThat(db.queryForObject("SELECT count(*) FROM client_shortlist_links WHERE tenant_id = ?::uuid",
                Long.class, t.toString())).isZero();
    }

    @Test
    void aReplyByDateMustFallBeforeTheLinkClosesAndNotInThePast() throws Exception {
        UUID t = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        String sub = sentToClient(t, job, client);

        Map<String, Object> late = pack(job, client, sub, "Sam L.");
        late.put("days", 3);
        late.put("replyBy", Instant.now().plus(5, ChronoUnit.DAYS).toString());
        create(t, late).andExpect(status().isBadRequest());
        Map<String, Object> past = pack(job, client, sub, "Sam L.");
        past.put("replyBy", Instant.now().minus(1, ChronoUnit.HOURS).toString());
        create(t, past).andExpect(status().isBadRequest());

        Map<String, Object> chosen = pack(job, client, sub, "Sam L.");
        Instant when = Instant.now().plus(4, ChronoUnit.DAYS).truncatedTo(ChronoUnit.SECONDS);
        chosen.put("replyBy", when.toString());
        chosen.put("replyByZone", "America/Toronto");
        JsonNode withZone = made(t, chosen);
        assertThat(Instant.parse(withZone.get("replyBy").asText())).isEqualTo(when);
        lookup(withZone.get("token").asText()).andExpect(jsonPath("$.replyByZone").value("America/Toronto"));
        for (String zone : List.of("Mars/Olympus", "SystemV/EST5", "+05:00", "UTC+05:00")) {
            Map<String, Object> badZone = pack(job, client, sub, "Sam L.");
            badZone.put("replyByZone", zone);
            create(t, badZone).andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.message").value(containsString("America/Toronto")));
        }

        // A link open for one day never asks for an answer after it closes.
        Map<String, Object> shortOne = pack(job, client, sub, "Sam L.");
        shortOne.put("days", 1);
        JsonNode one = made(t, shortOne);
        assertThat(Instant.parse(one.get("replyBy").asText())).isBeforeOrEqualTo(Instant.parse(one.get("expiresAt").asText()));
    }

    @Test
    void aSummaryCannotCarryAnEmailAddressOrPhoneNumber() throws Exception {
        UUID t = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        String sub = sentToClient(t, job, client);
        for (String summary : List.of("Reach her at sam.l@example.test", "Call +1 (416) 555-0199 any time")) {
            create(t, pack(job, client, sub, "Sam L.", summary)).andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.message").value(containsString("contact details")));
        }
        create(t, pack(job, client, sub, "Sam L.", "Java 2015 - 2023, $95/hr")).andExpect(status().isCreated());
    }

    @Test
    void quietMeansPastTheReplyByDateWithPeopleStillWaitingAndTheRecruiterRecordsAReminder() throws Exception {
        UUID t = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        String sub = sentToClient(t, job, client);
        String id = made(t, pack(job, client, sub, "Sam L.")).get("id").asText();

        mvc.perform(as(get("/api/v1/submittals/shortlists"), t))
                .andExpect(jsonPath("$[0].quiet").value(false))
                .andExpect(jsonPath("$[0].replyBy").isNotEmpty())
                .andExpect(jsonPath("$[0].waitingSubmittalIds[0]").value(sub))
                .andExpect(jsonPath("$[0].lastRemindedAt").value(nullValue()));
        // A response four days ago no longer hides a missed date: what counts is the reply-by.
        db.update("UPDATE client_shortlist_links SET reply_by = now() - interval '1 minute', last_response_at = now() WHERE id = ?::uuid", id);
        mvc.perform(as(get("/api/v1/submittals/shortlists"), t)).andExpect(jsonPath("$[0].quiet").value(true));

        mvc.perform(as(post("/api/v1/submittals/shortlists/{id}/reminded", id), t)).andExpect(status().isNoContent());
        mvc.perform(as(get("/api/v1/submittals/shortlists"), t)).andExpect(jsonPath("$[0].lastRemindedAt").isNotEmpty());
        mvc.perform(as(post("/api/v1/submittals/shortlists/{id}/reminded", UUID.randomUUID()), t))
                .andExpect(status().isNotFound());
    }

    @Test
    void theReplyByIsFoundForTheSubmittalsAskedAboutHoweverManyLinksThereAre() throws Exception {
        UUID t = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        String sub = sentToClient(t, job, client);
        Map<String, Object> early = pack(job, client, sub, "Sam L.");
        Instant first = Instant.now().plus(2, ChronoUnit.DAYS).truncatedTo(ChronoUnit.SECONDS);
        early.put("replyBy", first.toString());
        early.put("replyByZone", "America/Toronto");
        made(t, early);
        Map<String, Object> later = pack(job, client, sub, "Sam L.");
        later.put("replyBy", first.plus(3, ChronoUnit.DAYS).toString());
        made(t, later);
        // Older links do not fall off a list: the earliest open date for the person comes back.
        db.update("UPDATE client_shortlist_links SET created_at = now() - interval '13 days' WHERE tenant_id = ?::uuid", t.toString());
        String body = "{\"submittalIds\":[\"" + sub + "\",\"" + UUID.randomUUID() + "\"]}";
        mvc.perform(as(post("/api/v1/submittals/shortlists/reply-by"), t).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].submittalId").value(sub))
                .andExpect(jsonPath("$[0].replyBy").value(first.toString()))
                .andExpect(jsonPath("$[0].replyByZone").value("America/Toronto"));
        mvc.perform(as(post("/api/v1/submittals/shortlists/reply-by"), UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(jsonPath("$.length()").value(0));
        // Once answered, nobody is waiting on that date.
        respond(made(t, pack(job, client, sub, "Sam L.")).get("token").asText(), sub, "PASS", null).andExpect(status().isOk());
        mvc.perform(as(post("/api/v1/submittals/shortlists/reply-by"), t).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(jsonPath("$.length()").value(0));
    }

    private long steps(UUID tenant, String sub, boolean openOnly) {
        return db.queryForObject(
                "SELECT count(*) FROM next_steps n JOIN submittals s ON s.candidate_profile_id = n.subject_id AND s.tenant_id = n.tenant_id"
                        + " WHERE n.tenant_id = ?::uuid AND s.id = ?::uuid AND n.subject_type = 'CANDIDATE'"
                        + (openOnly ? " AND n.done_at IS NULL" : ""),
                Long.class, tenant.toString(), sub);
    }

    private List<Map<String, Object>> drafts(UUID tenant, String sub) {
        return db.queryForList(
                "SELECT status, inputs_json->>'stage' AS stage, review_required FROM ai_artifacts WHERE tenant_id = ?::uuid"
                        + " AND kind = 'CANDIDATE_UPDATE' AND inputs_json->>'submittal_id' = ? ORDER BY created_at",
                tenant.toString(), sub);
    }

    private static long pending(List<Map<String, Object>> rows) {
        return rows.stream().filter(r -> List.of("DRAFT", "READY_FOR_REVIEW").contains(r.get("status"))).count();
    }

    @Test
    void anInterviewAnswerKeepsTheClientsTimesAndMakesOneBookingStepAndOneCandidateDraft() throws Exception {
        UUID t = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        String sub = sentToClient(t, job, client);
        String token = made(t, pack(job, client, sub, "Sam L.")).get("token").asText();

        respond(token, sub, "PASS", "Tuesday").andExpect(status().isBadRequest());
        respond(token, sub, "INTERVIEW", "x".repeat(281)).andExpect(status().isBadRequest());
        respond(token, sub, "INTERVIEW", "  Tue or Wed after 2pm  ").andExpect(status().isOk());
        mvc.perform(as(get("/api/v1/submittals/{id}", sub), t))
                .andExpect(jsonPath("$.clientAvailability").value("Tue or Wed after 2pm"));

        Map<String, Object> step = db.queryForMap(
                "SELECT n.body, n.owner_user_id::text AS owner, n.due_on FROM next_steps n"
                        + " JOIN submittals s ON s.candidate_profile_id = n.subject_id WHERE s.id = ?::uuid AND n.tenant_id = ?::uuid",
                sub, t.toString());
        assertThat((String) step.get("body")).startsWith("Book the interview").contains("Tue or Wed after 2pm");
        assertThat(step.get("owner")).isEqualTo(USER);
        LocalDate due = ((java.sql.Date) step.get("due_on")).toLocalDate();
        assertThat(due).isAfter(LocalDate.now(ZoneOffset.UTC));
        assertThat(due.getDayOfWeek()).isNotIn(DayOfWeek.SATURDAY, DayOfWeek.SUNDAY);
        List<Map<String, Object>> rows = drafts(t, sub);
        assertThat(rows).hasSize(1);
        assertThat(rows.get(0).get("stage")).isEqualTo("interviewing");
        assertThat(rows.get(0).get("review_required")).isEqualTo(true);

        // The same answer again changes nothing.
        respond(token, sub, "INTERVIEW", "Tue or Wed after 2pm").andExpect(status().isOk());
        assertThat(steps(t, sub, false)).isEqualTo(1);
        assertThat(drafts(t, sub)).hasSize(1);

        // A mis-tap corrected inside the window: no booking step, no times, one draft that says so.
        respond(token, sub, "PASS", null).andExpect(status().isOk());
        assertThat(steps(t, sub, false)).isZero();
        mvc.perform(as(get("/api/v1/submittals/{id}", sub), t)).andExpect(jsonPath("$.clientAvailability").value(nullValue()));
        rows = drafts(t, sub);
        assertThat(pending(rows)).isEqualTo(1);
        assertThat(rows.stream().filter(r -> "ARCHIVED".equals(r.get("status"))).count()).isEqualTo(1);
        assertThat(rows.get(rows.size() - 1).get("stage")).isEqualTo("not_progressing");

        // And back again: still one step and one draft waiting for review.
        respond(token, sub, "INTERVIEW", null).andExpect(status().isOk());
        assertThat(steps(t, sub, true)).isEqualTo(1);
        assertThat(pending(drafts(t, sub))).isEqualTo(1);
    }

    @Test
    void onceTheBookingStepIsDoneTheClientCanNoLongerChangeTheirAnswer() throws Exception {
        UUID t = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        String sub = sentToClient(t, job, client);
        String token = made(t, pack(job, client, sub, "Sam L.")).get("token").asText();
        respond(token, sub, "INTERVIEW", null).andExpect(status().isOk())
                .andExpect(jsonPath("$.people[0].canAnswer").value(true));
        String step = db.queryForObject("SELECT id::text FROM next_steps WHERE tenant_id = ?::uuid", String.class, t.toString());
        mvc.perform(as(post("/api/v1/next-steps/{id}/done", step), t).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"done\":true}"))
                .andExpect(status().isOk());
        lookup(token).andExpect(jsonPath("$.people[0].canAnswer").value(false));
        respond(token, sub, "PASS", null).andExpect(status().isConflict());
        mvc.perform(as(get("/api/v1/submittals/{id}", sub), t)).andExpect(jsonPath("$.status").value("INTERVIEW"));
    }

    @Test
    void twoAnswersAtTheSameMomentLeaveOneDraftAndStepThatMatchTheFinalStatus() throws Exception {
        for (int round = 0; round < 5; round++) {
            UUID t = UUID.randomUUID();
            UUID job = UUID.randomUUID();
            UUID client = UUID.randomUUID();
            String sub = sentToClient(t, job, client);
            String token = made(t, pack(job, client, sub, "Sam L.")).get("token").asText();
            java.util.concurrent.CyclicBarrier together = new java.util.concurrent.CyclicBarrier(2);
            java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newFixedThreadPool(2);
            try {
                List<java.util.concurrent.Future<Integer>> answers = new java.util.ArrayList<>();
                for (String decision : List.of("INTERVIEW", "PASS")) {
                    answers.add(pool.submit(() -> {
                        together.await();
                        return respond(token, sub, decision, null).andReturn().getResponse().getStatus();
                    }));
                }
                // Under the lock the second answer waits, then counts as the same link changing its
                // answer inside the window: both are taken, one after the other, never half and half.
                for (var a : answers) assertThat(a.get()).as("round %d", round).isEqualTo(200);
            } finally {
                pool.shutdownNow();
            }
            String status = db.queryForObject("SELECT status FROM submittals WHERE id = ?::uuid", String.class, sub);
            List<Map<String, Object>> rows = drafts(t, sub);
            List<Map<String, Object>> waiting = rows.stream()
                    .filter(r -> List.of("DRAFT", "READY_FOR_REVIEW").contains(r.get("status"))).toList();
            assertThat(waiting).as("round %d", round).hasSize(1);
            assertThat(waiting.get(0).get("stage")).isEqualTo("INTERVIEW".equals(status) ? "interviewing" : "not_progressing");
            assertThat(steps(t, sub, true)).isEqualTo("INTERVIEW".equals(status) ? 1 : 0);
        }
    }

    @Test
    void aQuestionDraftsNothingForTheCandidate() throws Exception {
        UUID t = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        String sub = sentToClient(t, job, client);
        String token = made(t, pack(job, client, sub, "Sam L.")).get("token").asText();
        mvc.perform(post("/internal/v1/shortlists/respond").header("Authorization", INTERNAL)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + token + "\",\"submittalId\":\"" + sub + "\",\"decision\":\"MORE_INFO\",\"note\":\"Rate?\"}"))
                .andExpect(status().isOk());
        assertThat(drafts(t, sub)).isEmpty();
        assertThat(steps(t, sub, false)).isZero();
    }

    @Test
    void responsivenessIsTheMedianTimeToAFirstAnswerAndTheLateOnesOverNinetyDays() throws Exception {
        UUID t = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        // Known times: first answers after 24h, 72h (a day late) and 48h; one still waiting past its
        // date; one waiting but not due; one too old to count; one for another client.
        link(t, client, 10, 9, 2);
        link(t, client, 20, 17, 2);
        link(t, client, 30, 28, 3);
        link(t, client, 5, null, 2);
        link(t, client, 0, null, 2);
        link(t, client, 100, 99, 1);
        link(t, UUID.randomUUID(), 10, 3, 1);

        mvc.perform(as(get("/api/v1/clients/{id}/responsiveness", client), t))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.windowDays").value(90))
                .andExpect(jsonPath("$.links").value(5))
                .andExpect(jsonPath("$.answered").value(3))
                .andExpect(jsonPath("$.medianHoursToFirstAnswer").value(48.0))
                .andExpect(jsonPath("$.answeredLate").value(1))
                .andExpect(jsonPath("$.unansweredLate").value(1));
        // A question is not an answer: it does not count towards how quickly the client decides.
        UUID asker = UUID.randomUUID();
        UUID askJob = UUID.randomUUID();
        String asked = sentToClient(t, askJob, asker);
        String askToken = made(t, pack(askJob, asker, asked, "Sam L.")).get("token").asText();
        mvc.perform(post("/internal/v1/shortlists/respond").header("Authorization", INTERNAL)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + askToken + "\",\"submittalId\":\"" + asked + "\",\"decision\":\"MORE_INFO\",\"note\":\"Rate?\"}"))
                .andExpect(status().isOk());
        mvc.perform(as(get("/api/v1/clients/{id}/responsiveness", asker), t))
                .andExpect(jsonPath("$.links").value(1))
                .andExpect(jsonPath("$.answered").value(0))
                .andExpect(jsonPath("$.medianHoursToFirstAnswer").value(nullValue()));
        respond(askToken, asked, "INTERVIEW", null).andExpect(status().isOk());
        mvc.perform(as(get("/api/v1/clients/{id}/responsiveness", asker), t)).andExpect(jsonPath("$.answered").value(1));
        mvc.perform(as(get("/api/v1/clients/{id}/responsiveness", UUID.randomUUID()), t))
                .andExpect(jsonPath("$.links").value(0))
                .andExpect(jsonPath("$.medianHoursToFirstAnswer").value(nullValue()));
    }

    /** A link made {@code ago} days back, first answered {@code answeredAgo} days back, due {@code dueDays} after it was made. */
    private void link(UUID tenant, UUID client, int ago, Integer answeredAgo, int dueDays) {
        db.update(
                """
                INSERT INTO client_shortlist_links (id, tenant_id, job_id, client_id, contact_name, token_hash, expires_at,
                    created_at, reply_by, first_response_at, last_response_at)
                VALUES (gen_random_uuid(), ?::uuid, gen_random_uuid(), ?::uuid, 'Dana', md5(random()::text),
                    now() + interval '30 days', now() - make_interval(days => ?),
                    now() - make_interval(days => ?) + make_interval(days => ?),
                    now() - make_interval(days => ?::int), now() - make_interval(days => ?::int))
                """,
                tenant.toString(), client.toString(), ago, ago, dueDays, answeredAgo, answeredAgo);
    }
}
