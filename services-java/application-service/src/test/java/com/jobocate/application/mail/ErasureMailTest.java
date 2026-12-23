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

    @Test
    void unmatchedMailNamingThePersonIsDeletedByNameFirstAndLastNameAddressOrAttachment() throws Exception {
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

        erasure.erase(tenant, UUID.randomUUID(), fingerprints(tenant, "José O’Brien", "Jose.OBrien@personal-mail.example"));
        for (String gone : List.of(byName, byFirstLast, byEmail, inBody, byFile)) assertThat(count(gone)).as(gone).isZero();
        assertThat(count(unrelated)).isEqualTo(1);
        assertThat(db.queryForObject("SELECT count(*) FROM ai_artifacts WHERE id = ?::uuid", Integer.class, proposal)).isZero();
        assertThat(db.queryForObject("SELECT count(*) FROM application_event_outbox WHERE aggregate_id = ?::uuid", Integer.class, proposal))
                .isZero();
    }

    @Test
    void mailOnAnotherPersonsThreadIsRedactedAndFlaggedNotDeleted() throws Exception {
        UUID tenant = UUID.randomUUID();
        verifiedFirm(tenant);
        String[] other = submittal(tenant);
        String replyTo = send(tenant, other[0], other[1]);
        String id = inbound(reply(replyTo, "Yes to this one. We also liked José O'Brien (jose.obrien@personal-mail.example)."));

        erasure.erase(tenant, UUID.randomUUID(), fingerprints(tenant, "José O’Brien", "jose.obrien@personal-mail.example"));
        assertThat(count(id)).isEqualTo(1);
        assertThat(body(id)).isEqualTo("Yes to this one. We also liked [removed] ([removed]).");
        assertThat(db.queryForObject("SELECT erasure_review FROM mail_messages WHERE id = ?::uuid", Boolean.class, id)).isTrue();
        assertThat(db.queryForObject("SELECT submittal_id::text FROM mail_messages WHERE id = ?::uuid", String.class, id)).isEqualTo(other[0]);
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
        assertThat(db.queryForObject("SELECT erasure_review FROM mail_messages WHERE id = ?::uuid", Boolean.class, named)).isTrue();
        erasure.erase(tenant, UUID.randomUUID(), weak);
        assertThat(count(addressed)).isZero();
        assertThat(count(named)).isEqualTo(1);
    }

    @Test
    void withoutTheSameKeyNothingIsScanned() throws Exception {
        UUID tenant = UUID.randomUUID();
        String domain = verifiedFirm(tenant);
        String id = inbound(reply("decisions@reply." + domain, "Jane Marie Doe called"));
        NameFold.Fingerprinter other = NameFold.Fingerprinter.fromBase64(
                java.util.Base64.getEncoder().encodeToString("another-test-erasure-key-32-byte".getBytes(StandardCharsets.US_ASCII)));
        List<String> w = NameFold.words("Jane Doe");
        erasure.erase(tenant, UUID.randomUUID(), new Fingerprints(other.kid(), other.words(tenant, w), 2,
                other.firstLast(tenant, "jane", "doe"), null, false));
        assertThat(count(id)).isEqualTo(1);
        erasure.erase(tenant, UUID.randomUUID(), fingerprints(tenant, "Jane Doe", null));
        assertThat(count(id)).isZero();
    }

    @Test
    void theScanPagesThroughMoreRowsThanOnePage() throws Exception {
        UUID tenant = UUID.randomUUID();
        List<Object[]> rows = new ArrayList<>();
        for (int i = 0; i < MailErasureScanner.PAGE + 120; i++) {
            rows.add(new Object[] {UUID.randomUUID(), tenant, i == MailErasureScanner.PAGE + 100 ? "Notes on Jane Doe" : "Notes " + i});
        }
        db.batchUpdate("INSERT INTO mail_messages (id, tenant_id, direction, route, body_text, at, proposal_status)"
                + " VALUES (?, ?, 'INBOUND', 'FORWARDING', ?, now(), 'NONE')", rows);
        erasure.erase(tenant, UUID.randomUUID(), fingerprints(tenant, "Jane Doe", null));
        assertThat(db.queryForObject("SELECT count(*) FROM mail_messages WHERE tenant_id = ?::uuid", Integer.class, tenant.toString()))
                .isEqualTo(MailErasureScanner.PAGE + 119);
    }
}
