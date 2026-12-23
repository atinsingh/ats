package com.jobocate.application.mail;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.IntegrationTestBase;
import com.jobocate.application.TestMail;
import com.jobocate.application.api.ApplicationController.CreateApplicationRequest;
import com.jobocate.application.application.CandidateErasureService;
import com.jobocate.application.application.CandidateErasureService.Fingerprints;
import com.jobocate.application.application.MailErasureScanner;
import com.jobocate.platform.privacy.NameFold;
import com.jobocate.platform.security.TenantIdentityFilter;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** IATS-273: erasing a person removes their mail, and finds mail elsewhere that names them. */
@AutoConfigureMockMvc
@org.junit.jupiter.api.extension.ExtendWith(org.springframework.boot.test.system.OutputCaptureExtension.class)
class ErasureMailTest extends IntegrationTestBase {

    private static final String TENANT = TenantIdentityFilter.DEV_TENANT_HEADER;
    private static final String USER = "33333333-3333-3333-3333-333333333374";
    private static final String INTERNAL = "Bearer jobocate-internal-dev-token";
    /** The same test-only key IntegrationTestBase gives the service. */
    static final NameFold.Fingerprinter KEY = NameFold.Fingerprinter.fromBase64("dGVzdC1vbmx5LWVyYXN1cmUta2V5LTMyLWJ5dGVzLWxvbmch");

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate db;
    @Autowired CandidateErasureService erasure;

    @BeforeEach
    void reset() {
        TestMail.RELAYED.clear();
        TestMail.relayDown = false;
    }

    private MockHttpServletRequestBuilder as(MockHttpServletRequestBuilder req, UUID tenant) {
        return req.header(TENANT, tenant.toString()).header("X-Jobocate-User-Id", USER);
    }

    private JsonNode call(ResultActions r) throws Exception {
        String body = r.andReturn().getResponse().getContentAsString();
        return body.isBlank() ? null : json.readTree(body);
    }

    private ResultActions postJson(MockHttpServletRequestBuilder req, UUID tenant, Object body) throws Exception {
        return mvc.perform(as(req, tenant).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(body)));
    }

    private String verifiedFirm(UUID tenant) throws Exception {
        String domain = "erase-" + tenant.toString().substring(0, 8) + ".co.uk";
        JsonNode d = call(postJson(post("/api/v1/mail/domain"), tenant, Map.of("domain", domain)).andExpect(status().isCreated()));
        for (JsonNode r : d.get("records")) {
            String name = r.get("name").asText();
            String value = r.get("value").asText();
            if ("MX".equals(r.get("type").asText())) TestMail.MX.put(name, List.of(value.substring(value.indexOf(' ') + 1)));
            else TestMail.TXT.merge(name, List.of(value), (a, b) -> { List<String> l = new ArrayList<>(a); l.addAll(b); return l; });
        }
        postJson(post("/api/v1/mail/domain/verify"), tenant, Map.of()).andExpect(status().isOk());
        postJson(put("/api/v1/mail/sender"), tenant, Map.of("localPart", "sam", "displayName", "Sam Lee", "timeZone", "UTC"))
                .andExpect(status().isOk());
        return domain;
    }

    private String[] submittal(UUID tenant) throws Exception {
        UUID person = UUID.randomUUID();
        String app = call(postJson(post("/api/v1/applications"), tenant,
                new CreateApplicationRequest(UUID.randomUUID(), person, null, null)).andExpect(status().isCreated())).get("id").asText();
        String sub = call(postJson(post("/api/v1/submittals"), tenant,
                Map.of("applicationId", app, "clientId", UUID.randomUUID().toString())).andExpect(status().isCreated())).get("id").asText();
        return new String[] {sub, person.toString()};
    }

    /** Sends the submittal from Insyght and returns its Reply-To address. */
    private String send(UUID tenant, String sub, String person) throws Exception {
        TestMail.cv(tenant, UUID.fromString(person), new com.jobocate.application.mail.ResumeFiles.ResumeFile(
                "cv.pdf", "application/pdf", "%PDF-1.4 synthetic".getBytes(StandardCharsets.US_ASCII)));
        Map<String, Object> mail = new LinkedHashMap<>();
        mail.put("toEmail", "dana@client-firm.example");
        mail.put("toName", "Dana Client");
        mail.put("subject", "One person for you");
        mail.put("body", "Hello Dana");
        mail.put("attachCv", true);
        JsonNode preview = call(postJson(post("/api/v1/submittals/{id}/mail/preview", sub), tenant, mail).andExpect(status().isOk()));
        mail.put("approved", true);
        mail.put("approvalToken", preview.get("approvalToken").asText());
        postJson(post("/api/v1/submittals/{id}/mail/send", sub), tenant, mail).andExpect(status().isCreated());
        String raw = TestMail.RELAYED.stream().filter(r -> r.recipients().contains("dana@client-firm.example"))
                .reduce((a, b) -> b).orElseThrow().text();
        for (String line : raw.substring(0, raw.indexOf("\r\n\r\n")).split("\r\n")) {
            if (line.startsWith("Reply-To:")) return line.substring(9).trim();
        }
        throw new IllegalStateException("no Reply-To");
    }

    private Map<String, Object> reply(String to, String body) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("messageId", "<" + UUID.randomUUID() + "@client-firm.example>");
        m.put("recipients", List.of(to));
        m.put("fromAddress", "dana@client-firm.example");
        m.put("fromName", "Dana Client");
        m.put("subject", "Re: candidates");
        m.put("receivedAt", Instant.now().toString());
        m.put("textBody", body);
        m.put("autoSubmitted", false);
        m.put("bounce", false);
        m.put("auth", Map.of("spf", "pass", "dkim", "pass", "dmarc", "pass", "aligned", true));
        return m;
    }

    private String inbound(Map<String, Object> mail) throws Exception {
        return call(mvc.perform(post("/internal/v1/inbound-mail").header("Authorization", INTERNAL)
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(mail))).andExpect(status().isOk()))
                .get("id").asText();
    }

    private static Fingerprints fingerprints(UUID tenant, String fullName, String email) {
        List<String> w = NameFold.words(fullName);
        boolean strong = NameFold.strongName(w);
        return new Fingerprints(KEY.kid(), strong ? KEY.words(tenant, w) : null, strong ? w.size() : 0,
                strong ? KEY.firstLast(tenant, w.get(0), w.get(w.size() - 1)) : null, KEY.email(tenant, email), !strong);
    }

    private String body(String id) {
        return db.queryForObject("SELECT body_text FROM mail_messages WHERE id = ?::uuid", String.class, id);
    }

    private int count(String id) {
        return db.queryForObject("SELECT count(*) FROM mail_messages WHERE id = ?::uuid", Integer.class, id);
    }

    @Test
    void erasingThePersonRemovesTheirThreadsMailAndProposals() throws Exception {
        UUID tenant = UUID.randomUUID();
        verifiedFirm(tenant);
        String[] s = submittal(tenant);
        String replyTo = send(tenant, s[0], s[1]);
        String mailId = inbound(reply(replyTo, "Interview please"));
        String artifact = db.queryForObject("SELECT proposal_artifact_id::text FROM mail_messages WHERE id = ?::uuid", String.class, mailId);
        postJson(post("/api/v1/submittals/{id}/calls", s[0]), tenant, Map.of("note", "Spoke to Dana")).andExpect(status().isCreated());
        String[] other = submittal(tenant);
        send(tenant, other[0], other[1]);

        erasure.erase(tenant, UUID.fromString(s[1]));
        assertThat(db.queryForObject("SELECT count(*) FROM mail_threads WHERE submittal_id = ?::uuid", Integer.class, s[0])).isZero();
        assertThat(db.queryForObject("SELECT count(*) FROM mail_messages WHERE tenant_id = ?::uuid AND (submittal_id = ?::uuid"
                + " OR body_text LIKE 'Interview please%')", Integer.class, tenant.toString(), s[0])).isZero();
        assertThat(db.queryForObject("SELECT count(*) FROM ai_artifacts WHERE id = ?::uuid", Integer.class, artifact)).isZero();
        assertThat(db.queryForObject("SELECT count(*) FROM application_event_outbox WHERE aggregate_id = ?::uuid", Integer.class, artifact))
                .isZero();
        assertThat(db.queryForObject("SELECT count(*) FROM mail_threads WHERE submittal_id = ?::uuid", Integer.class, other[0])).isEqualTo(1);
    }

    private String reason(String id) {
        return db.queryForObject("SELECT erasure_review_reason FROM mail_messages WHERE id = ?::uuid", String.class, id);
    }

    private boolean flagged(String id) {
        return db.queryForObject("SELECT erasure_review FROM mail_messages WHERE id = ?::uuid", Boolean.class, id);
    }

    @Test
    void unmatchedMailWithTheAddressIsDeletedAndANameAloneOnlyGoesToReview() throws Exception {
        UUID tenant = UUID.randomUUID();
        String domain = verifiedFirm(tenant);
        String to = "decisions@reply." + domain;
        String byName = inbound(reply(to, "Forwarding: JOSE O'BRIEN looks good to us"));
        String byFirstLast = inbound(reply(to, "We met José Antonio O’Brien yesterday"));
        Map<String, Object> e = reply(to, "See below");
        e.put("fromAddress", "jose.obrien@personal-mail.example");
        String byEmail = inbound(e);
        String inBody = inbound(reply(to, "Contact: <Jose.OBrien@Personal-Mail.example>."));
        Map<String, Object> a = reply(to, "CV attached");
        a.put("attachments", List.of(Map.of("filename", "José_O’Brien_CV.pdf", "contentType", "application/pdf", "size", 10)));
        String byFile = inbound(a);
        String unrelated = inbound(reply(to, "About Sam Lee and Brien Jose's cousin instead"));
        String proposal = db.queryForObject("SELECT proposal_artifact_id::text FROM mail_messages WHERE id = ?::uuid", String.class, byName);

        String proposalByEmail = db.queryForObject("SELECT proposal_artifact_id::text FROM mail_messages WHERE id = ?::uuid",
                String.class, inBody);

        erasure.erase(tenant, UUID.randomUUID(), fingerprints(tenant, "José O’Brien", "Jose.OBrien@personal-mail.example"));
        for (String gone : List.of(byEmail, inBody)) assertThat(count(gone)).as(gone).isZero();
        // A name alone (full, first and last, or in a file name) is never changed automatically: it waits for review.
        for (String kept : List.of(byName, byFirstLast, byFile)) {
            assertThat(count(kept)).as(kept).isEqualTo(1);
            assertThat(flagged(kept)).as(kept).isTrue();
            assertThat(reason(kept)).as(kept).isEqualTo("name_only");
        }
        assertThat(body(byName)).isEqualTo("Forwarding: JOSE O'BRIEN looks good to us");
        assertThat(body(byFirstLast)).isEqualTo("We met José Antonio O’Brien yesterday");
        assertThat(db.queryForObject("SELECT attachments::text FROM mail_messages WHERE id = ?::uuid", String.class, byFile))
                .contains("Brien");
        assertThat(count(unrelated)).isEqualTo(1);
        assertThat(flagged(unrelated)).isFalse();
        assertThat(db.queryForObject("SELECT count(*) FROM ai_artifacts WHERE id = ?::uuid", Integer.class, proposalByEmail)).isZero();
        assertThat(db.queryForObject("SELECT count(*) FROM application_event_outbox WHERE aggregate_id = ?::uuid", Integer.class,
                proposalByEmail)).isZero();
        assertThat(proposal).isNotNull();
    }

    @Test
    void mailOnAnotherPersonsThreadHasTheAddressRedactedAndTheNameSentToReview() throws Exception {
        UUID tenant = UUID.randomUUID();
        verifiedFirm(tenant);
        String[] other = submittal(tenant);
        String replyTo = send(tenant, other[0], other[1]);
        String id = inbound(reply(replyTo, "Yes to this one. We also liked José O'Brien (jose.obrien@personal-mail.example)."));
        db.update("UPDATE mail_threads SET subject = 'Two people: Sam and jose.obrien@personal-mail.example' WHERE submittal_id = ?::uuid",
                UUID.fromString(other[0]));

        erasure.erase(tenant, UUID.randomUUID(), fingerprints(tenant, "José O’Brien", "jose.obrien@personal-mail.example"));
        assertThat(count(id)).isEqualTo(1);
        assertThat(body(id)).isEqualTo("Yes to this one. We also liked José O'Brien ([removed]).");
        assertThat(reason(id)).isEqualTo("name_only");
        assertThat(db.queryForObject("SELECT submittal_id::text FROM mail_messages WHERE id = ?::uuid", String.class, id)).isEqualTo(other[0]);
        assertThat(db.queryForObject("SELECT subject FROM mail_threads WHERE submittal_id = ?::uuid", String.class,
                UUID.fromString(other[0]))).isEqualTo("Two people: Sam and [removed]");
        assertThat(db.queryForObject("SELECT client_name FROM mail_threads WHERE submittal_id = ?::uuid", String.class,
                UUID.fromString(other[0]))).isEqualTo("Dana Client");
        // The client contact on that thread is untouched.
        assertThat(db.queryForObject("SELECT client_email FROM mail_threads WHERE submittal_id = ?::uuid", String.class,
                UUID.fromString(other[0]))).isEqualTo("dana@client-firm.example");
    }

    @Test
    void aWeakNameIsFlaggedNeverDeletedButAnAddressStillErases() throws Exception {
        UUID tenant = UUID.randomUUID();
        String domain = verifiedFirm(tenant);
        String to = "decisions@reply." + domain;
        String named = inbound(reply(to, "Madonna is available Monday"));
        Map<String, Object> e = reply(to, "From her own address");
        e.put("fromAddress", "madonna@personal-mail.example");
        String addressed = inbound(e);
        Fingerprints weak = fingerprints(tenant, "Madonna", "madonna@personal-mail.example");
        assertThat(weak.nameWeak()).isTrue();
        assertThat(weak.name()).isNull();
        // Even if a weak name fingerprint arrives (an older or misbehaving sender), it only flags.
        Fingerprints leaked = new Fingerprints(KEY.kid(), KEY.words(tenant, List.of("madonna")), 1, null, null, true);
        erasure.erase(tenant, UUID.randomUUID(), leaked);
        assertThat(count(named)).isEqualTo(1);
        assertThat(body(named)).isEqualTo("Madonna is available Monday");
        assertThat(flagged(named)).isTrue();
        assertThat(reason(named)).isEqualTo("weak_name");
        erasure.erase(tenant, UUID.randomUUID(), weak);
        assertThat(count(addressed)).isZero();
        assertThat(count(named)).isEqualTo(1);
    }

    @Test
    void withoutTheSameKeyNothingIsScanned() throws Exception {
        UUID tenant = UUID.randomUUID();
        String domain = verifiedFirm(tenant);
        String id = inbound(reply("decisions@reply." + domain, "Jane Marie Doe called from jane.doe@personal-mail.example"));
        NameFold.Fingerprinter other = NameFold.Fingerprinter.fromBase64(
                java.util.Base64.getEncoder().encodeToString("another-test-erasure-key-32-byte".getBytes(StandardCharsets.US_ASCII)));
        List<String> w = NameFold.words("Jane Doe");
        CandidateErasureService.Result mismatch = erasure.erase(tenant, UUID.randomUUID(), new Fingerprints(other.kid(),
                other.words(tenant, w), 2, other.firstLast(tenant, "jane", "doe"),
                other.email(tenant, "jane.doe@personal-mail.example"), false));
        assertThat(mismatch.incomplete()).isTrue();
        assertThat(count(id)).isEqualTo(1);
        assertThat(flagged(id)).isFalse();
        erasure.erase(tenant, UUID.randomUUID(), fingerprints(tenant, "Jane Doe", "jane.doe@personal-mail.example"));
        assertThat(count(id)).isZero();
    }

    @Test
    void theScanPagesThroughMoreRowsThanOnePage() throws Exception {
        UUID tenant = UUID.randomUUID();
        List<Object[]> rows = new ArrayList<>();
        for (int i = 0; i < MailErasureScanner.PAGE + 120; i++) {
            rows.add(new Object[] {UUID.randomUUID(), tenant,
                i == MailErasureScanner.PAGE + 100 ? "Notes: jane.doe@personal-mail.example" : "Notes " + i});
        }
        db.batchUpdate("INSERT INTO mail_messages (id, tenant_id, direction, route, body_text, at, proposal_status)"
                + " VALUES (?, ?, 'INBOUND', 'FORWARDING', ?, now(), 'NONE')", rows);
        erasure.erase(tenant, UUID.randomUUID(), fingerprints(tenant, "Jane Doe", "jane.doe@personal-mail.example"));
        assertThat(db.queryForObject("SELECT count(*) FROM mail_messages WHERE tenant_id = ?::uuid", Integer.class, tenant.toString()))
                .isEqualTo(MailErasureScanner.PAGE + 119);
    }

    @Test
    void moreThanFiveDeletionsAreRedactedAndFlaggedInstead() throws Exception {
        UUID tenant = UUID.randomUUID();
        String domain = verifiedFirm(tenant);
        List<String> ids = new ArrayList<>();
        for (int i = 0; i <= MailErasureScanner.MAX_DELETES; i++) {
            ids.add(inbound(reply("decisions@reply." + domain, "Note " + i + ": jane.doe@personal-mail.example")));
        }
        CandidateErasureService.Result result =
                erasure.erase(tenant, UUID.randomUUID(), fingerprints(tenant, "Jane Doe", "jane.doe@personal-mail.example"));
        assertThat(result.incomplete()).isTrue();
        for (int i = 0; i < ids.size(); i++) {
            String id = ids.get(i);
            assertThat(count(id)).isEqualTo(1);
            assertThat(body(id)).isEqualTo("Note " + i + ": [removed]");
            assertThat(reason(id)).isEqualTo("bulk_delete");
        }
    }

    @Test
    void anAddressInFromIsRedactedEverywhereAndTheNameIsLeftForReview() throws Exception {
        UUID tenant = UUID.randomUUID();
        verifiedFirm(tenant);
        String[] other = submittal(tenant);
        String replyTo = send(tenant, other[0], other[1]);
        Map<String, Object> m = reply(replyTo, "Regards, José O’Brien, jose.obrien@personal-mail.example");
        m.put("fromAddress", "jose.obrien@personal-mail.example");
        m.put("fromName", "José O'Brien");
        m.put("subject", "From jose.obrien@personal-mail.example about the role");
        m.put("attachments", List.of(Map.of("filename", "jose.obrien@personal-mail.example CV.pdf", "contentType", "application/pdf", "size", 10)));
        String id = inbound(m);
        CandidateErasureService.Result result =
                erasure.erase(tenant, UUID.randomUUID(), fingerprints(tenant, "José O’Brien", "jose.obrien@personal-mail.example"));
        Map<String, Object> row = db.queryForMap(
                "SELECT from_address, from_name, subject, body_text, attachments::text AS att, erasure_review FROM mail_messages WHERE id = ?::uuid",
                id);
        assertThat(row.get("from_address")).isNull();
        assertThat(row.get("from_name")).isEqualTo("José O'Brien");
        assertThat(row.get("subject")).isEqualTo("From [removed] about the role");
        assertThat(row.get("body_text")).isEqualTo("Regards, José O’Brien, [removed]");
        assertThat((String) row.get("att")).contains("[removed] CV.pdf").doesNotContain("personal-mail");
        assertThat(row.get("erasure_review")).isEqualTo(true);
        assertThat(result.incomplete()).isTrue();
    }

    @Test
    void aMatchOnAFirmOrClientAddressIsFlaggedAndLogged(org.springframework.boot.test.system.CapturedOutput output) throws Exception {
        UUID tenant = UUID.randomUUID();
        String domain = verifiedFirm(tenant);
        String[] s = submittal(tenant);
        send(tenant, s[0], s[1]);
        String to = "decisions@reply." + domain;
        String client = inbound(reply(to, "Ask dana@client-firm.example"));
        String firm = inbound(reply(to, "Ask sam@" + domain));
        erasure.erase(tenant, UUID.randomUUID(), fingerprints(tenant, "Dana Client", "dana@client-firm.example"));
        assertThat(count(client)).isEqualTo(1);
        assertThat(body(client)).isEqualTo("Ask dana@client-firm.example");
        assertThat(reason(client)).isEqualTo("excluded_address");
        erasure.erase(tenant, UUID.randomUUID(), fingerprints(tenant, "Sam Lee", "sam@" + domain));
        assertThat(count(firm)).isEqualTo(1);
        assertThat(reason(firm)).isEqualTo("excluded_address");
        assertThat(output.getOut() + output.getErr()).contains("is the firm's or a client's");
    }

    @Test
    void aRedactedOutboundMessageIsNeverSentAsItWas() throws Exception {
        UUID tenant = UUID.randomUUID();
        verifiedFirm(tenant);
        String[] other = submittal(tenant);
        send(tenant, other[0], other[1]);
        UUID thread = db.queryForObject("SELECT id FROM mail_threads WHERE submittal_id = ?::uuid", UUID.class, UUID.fromString(other[0]));
        UUID out = UUID.randomUUID();
        db.update("INSERT INTO mail_messages (id, tenant_id, thread_id, submittal_id, direction, route, body_text, at, proposal_status)"
                + " VALUES (?, ?, ?, ?::uuid, 'OUTBOUND', 'OUTBOUND', 'Also consider jane.doe@personal-mail.example', now(), 'NONE')",
                out, tenant, thread, other[0]);
        db.update("INSERT INTO mail_outbox (id, tenant_id, mail_message_id, envelope_from, recipients, raw)"
                + " VALUES (?, ?, ?, 'bounces@x.example', 'dana@client-firm.example', ?)",
                UUID.randomUUID(), tenant, out, "raw bytes naming jane".getBytes(StandardCharsets.US_ASCII));
        erasure.erase(tenant, UUID.randomUUID(), fingerprints(tenant, "Jane Doe", "jane.doe@personal-mail.example"));
        assertThat(body(out.toString())).isEqualTo("Also consider [removed]");
        assertThat(db.queryForObject("SELECT raw IS NULL AND failed_at IS NOT NULL AND recipients = '' FROM mail_outbox WHERE mail_message_id = ?",
                Boolean.class, out)).isTrue();
    }

    // ---- the erasure review queue ----

    private ResultActions admin(MockHttpServletRequestBuilder req, UUID tenant, String roles) throws Exception {
        return mvc.perform(as(req, tenant).header("X-Jobocate-Roles", roles).contentType(MediaType.APPLICATION_JSON).content("{}"));
    }

    @Test
    void adminsWorkTheReviewQueueOfTheirOwnFirmOnly() throws Exception {
        UUID tenant = UUID.randomUUID();
        String domain = verifiedFirm(tenant);
        String to = "decisions@reply." + domain;
        String a = inbound(reply(to, "Jane Doe called"));
        String b = inbound(reply(to, "Jane Doe again, about Jane Doe"));
        String c = inbound(reply(to, "Jane Doe once more"));
        CandidateErasureService.Result result = erasure.erase(tenant, UUID.randomUUID(), fingerprints(tenant, "Jane Doe", null));
        assertThat(result.incomplete()).isTrue();

        JsonNode list = call(admin(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/v1/mail/erasure-review"),
                tenant, "TENANT_ADMIN").andExpect(status().isOk()));
        assertThat(list).hasSize(3);
        assertThat(list.get(0).get("reason").asText()).isEqualTo("name_only");
        assertThat(list.get(0).has("fromAddress")).isTrue();
        assertThat(list.get(0).has("receivedAt")).isTrue();
        assertThat(call(admin(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/v1/mail/erasure-review/count"),
                tenant, "TENANT_ADMIN")).get("count").asInt()).isEqualTo(3);

        // Recruiters cannot see or act; another firm gets 404.
        admin(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/v1/mail/erasure-review"), tenant, "RECRUITER")
                .andExpect(status().isForbidden());
        admin(post("/api/v1/mail/erasure-review/{id}/dismiss", a), tenant, "RECRUITER").andExpect(status().isForbidden());
        admin(post("/api/v1/mail/erasure-review/{id}/delete", a), UUID.randomUUID(), "TENANT_ADMIN").andExpect(status().isNotFound());

        assertThat(call(admin(post("/api/v1/mail/erasure-review/{id}/delete", a), tenant, "TENANT_ADMIN").andExpect(status().isOk()))
                .get("count").asInt()).isEqualTo(2);
        assertThat(count(a)).isZero();
        mvc.perform(as(post("/api/v1/mail/erasure-review/{id}/redact", b), tenant).header("X-Jobocate-Roles", "TENANT_ADMIN")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"text\":\"again\"}"))
                .andExpect(status().isOk());
        assertThat(body(b)).isEqualTo("Jane Doe [removed], about Jane Doe");
        assertThat(flagged(b)).isFalse();
        assertThat(call(admin(post("/api/v1/mail/erasure-review/{id}/redact", c), tenant, "SUPER_ADMIN").andExpect(status().isOk()))
                .get("count").asInt()).isZero();
        assertThat(body(c)).isNull();
        admin(post("/api/v1/mail/erasure-review/{id}/dismiss", c), tenant, "TENANT_ADMIN").andExpect(status().isNotFound());
        for (String[] audited : List.of(new String[] {"delete", a}, new String[] {"redact", b}, new String[] {"redact", c})) {
            assertThat(db.queryForObject("SELECT count(*) FROM application_event_outbox WHERE event_type = ? AND aggregate_id = ?::uuid",
                    Integer.class, "audit.mail.erasure_review." + audited[0], audited[1])).isEqualTo(1);
        }
    }

    @Test
    void dismissClearsTheFlagAndKeepsTheMessage() throws Exception {
        UUID tenant = UUID.randomUUID();
        String domain = verifiedFirm(tenant);
        String a = inbound(reply("decisions@reply." + domain, "Madonna called"));
        Fingerprints leaked = new Fingerprints(KEY.kid(), KEY.words(tenant, List.of("madonna")), 1, null, null, true);
        erasure.erase(tenant, UUID.randomUUID(), leaked);
        assertThat(call(admin(post("/api/v1/mail/erasure-review/{id}/dismiss", a), tenant, "TENANT_ADMIN").andExpect(status().isOk()))
                .get("count").asInt()).isZero();
        assertThat(body(a)).isEqualTo("Madonna called");
        assertThat(flagged(a)).isFalse();
        assertThat(reason(a)).isNull();
    }

    @Test
    void reviewRedactionClearsAddressesAndTheThreadsOwnFields() throws Exception {
        UUID tenant = UUID.randomUUID();
        verifiedFirm(tenant);
        String[] s = submittal(tenant);
        String replyTo = send(tenant, s[0], s[1]);
        String exact = inbound(reply(replyTo, "Jane Doe asked about it"));
        String full = inbound(reply(replyTo, "Jane Doe again"));
        db.update("UPDATE mail_messages SET from_address = 'dana@client-firm.example',"
                + " to_addresses = 'Dana@CLIENT-firm.example, other@x.example' WHERE id = ?::uuid", exact);
        db.update("UPDATE mail_threads SET subject = 'For dana@client-firm.example' WHERE submittal_id = ?::uuid", UUID.fromString(s[0]));
        erasure.erase(tenant, UUID.randomUUID(), fingerprints(tenant, "Jane Doe", null));
        assertThat(reason(exact)).isEqualTo("name_only");

        mvc.perform(as(post("/api/v1/mail/erasure-review/{id}/redact", exact), tenant).header("X-Jobocate-Roles", "TENANT_ADMIN")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"text\":\"dana@client-firm.example\"}"))
                .andExpect(status().isOk());
        Map<String, Object> row = db.queryForMap("SELECT from_address, to_addresses FROM mail_messages WHERE id = ?::uuid", exact);
        assertThat(row.get("from_address")).isNull();
        assertThat(row.get("to_addresses")).isEqualTo("[removed], other@x.example");
        Map<String, Object> thread = db.queryForMap("SELECT subject, client_email FROM mail_threads WHERE submittal_id = ?::uuid",
                UUID.fromString(s[0]));
        assertThat(thread.get("subject")).isEqualTo("For [removed]");
        assertThat(thread.get("client_email")).isNull();

        admin(post("/api/v1/mail/erasure-review/{id}/redact", full), tenant, "TENANT_ADMIN").andExpect(status().isOk());
        Map<String, Object> cleared = db.queryForMap(
                "SELECT from_address, to_addresses, body_text, subject FROM mail_messages WHERE id = ?::uuid", full);
        assertThat(cleared.values()).containsOnlyNulls();
        Map<String, Object> threadCleared = db.queryForMap("SELECT subject, client_name FROM mail_threads WHERE submittal_id = ?::uuid",
                UUID.fromString(s[0]));
        assertThat(threadCleared.values()).containsOnlyNulls();
    }

    @Test
    void erasureClearsDecisionNotesEvenOnAPlacedPersonsSubmittal() throws Exception {
        UUID tenant = UUID.randomUUID();
        String[] s = submittal(tenant);
        UUID app = db.queryForObject("SELECT application_id FROM submittals WHERE id = ?::uuid", UUID.class, s[0]);
        db.update("INSERT INTO placements (id, tenant_id, application_id, job_id, candidate_profile_id, start_date, end_date, bill_rate, pay_rate)"
                + " SELECT ?, tenant_id, id, job_id, candidate_profile_id, current_date, current_date + 30, 100, 70 FROM applications WHERE id = ?",
                UUID.randomUUID(), app);
        db.update("INSERT INTO submittal_decisions (id, tenant_id, submittal_id, decision, channel, received_at, note, previous_note)"
                + " VALUES (?, ?, ?::uuid, 'INTERVIEW', 'phone', now(), 'Spoke to Jane Doe', 'Earlier: Jane Doe')",
                UUID.randomUUID(), tenant, s[0]);
        erasure.erase(tenant, UUID.fromString(s[1]));
        Map<String, Object> d = db.queryForMap("SELECT note, previous_note FROM submittal_decisions WHERE submittal_id = ?::uuid",
                UUID.fromString(s[0]));
        assertThat(d.values()).containsOnlyNulls();
    }
}
