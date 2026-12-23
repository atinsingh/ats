package com.jobocate.application.mail;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.IntegrationTestBase;
import com.jobocate.application.TestMail;
import com.jobocate.application.api.ApplicationController.CreateApplicationRequest;
import com.jobocate.application.application.CandidateErasureService;
import com.jobocate.platform.security.TenantIdentityFilter;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.apache.james.jdkim.DKIMVerifier;
import org.apache.james.jdkim.api.SignatureRecord;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * IATS-273 end to end inside application-service: register and verify the agency domain, send a
 * submittal from Insyght (DKIM checked by Apache jDKIM), receive the client's reply, take the AI
 * proposal, confirm it, and check chases, the audit export, retention, erasure and tenant isolation.
 */
@AutoConfigureMockMvc
class MailFlowTest extends IntegrationTestBase {

    private static final String TENANT = TenantIdentityFilter.DEV_TENANT_HEADER;
    private static final String USER = "33333333-3333-3333-3333-333333333373";
    private static final String INTERNAL = "Bearer jobocate-internal-dev-token";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate db;
    @Autowired MailRetentionJob retention;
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

    /** A firm with a verified domain and a recruiter sending address. Returns the domain. */
    private String verifiedFirm(UUID tenant) throws Exception {
        String domain = "agency-" + tenant.toString().substring(0, 8) + ".co.uk";
        JsonNode d = call(postJson(post("/api/v1/mail/domain"), tenant, Map.of("domain", domain.toUpperCase()))
                .andExpect(status().isCreated()));
        publish(d);
        postJson(post("/api/v1/mail/domain/verify"), tenant, Map.of()).andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("VERIFIED"));
        postJson(put("/api/v1/mail/sender"), tenant, Map.of("localPart", "sam", "displayName", "Sam Lee",
                "copyTo", "sam@" + domain, "timeZone", "Europe/London")).andExpect(status().isOk());
        return domain;
    }

    private static void publish(JsonNode view) {
        for (JsonNode r : view.get("records")) {
            String name = r.get("name").asText();
            String value = r.get("value").asText();
            if ("MX".equals(r.get("type").asText())) TestMail.MX.put(name, List.of(value.substring(value.indexOf(' ') + 1)));
            else TestMail.TXT.merge(name, List.of(value), (a, b) -> { List<String> l = new ArrayList<>(a); l.addAll(b); return l; });
        }
    }

    private String[] submittal(UUID tenant) throws Exception {
        UUID person = UUID.randomUUID();
        String app = call(postJson(post("/api/v1/applications"), tenant,
                new CreateApplicationRequest(UUID.randomUUID(), person, null, null)).andExpect(status().isCreated())).get("id").asText();
        String sub = call(postJson(post("/api/v1/submittals"), tenant,
                Map.of("applicationId", app, "clientId", UUID.randomUUID().toString())).andExpect(status().isCreated())).get("id").asText();
        return new String[] {sub, person.toString()};
    }

    private Map<String, Object> email(String body) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("toEmail", "dana@client-firm.example");
        m.put("toName", "Dana Client");
        m.put("subject", "Senior Welder: one person for you");
        m.put("body", body);
        m.put("attachCv", true);
        return m;
    }

    /** Preview, approve and send. Returns the relayed submittal (the client's copy). */
    private TestMail.Relayed send(UUID tenant, String sub, String person) throws Exception {
        TestMail.cv(tenant, UUID.fromString(person), new ResumeFiles.ResumeFile("cv.pdf", "application/pdf",
                "%PDF-1.4 synthetic cv".getBytes(StandardCharsets.US_ASCII)));
        JsonNode preview = call(postJson(post("/api/v1/submittals/{id}/mail/preview", sub), tenant, email("Hello Dana,\nSee attached."))
                .andExpect(status().isOk()));
        Map<String, Object> send = email("Hello Dana,\nSee attached.");
        send.put("approved", true);
        send.put("approvalToken", preview.get("approvalToken").asText());
        postJson(post("/api/v1/submittals/{id}/mail/send", sub), tenant, send).andExpect(status().isCreated());
        return TestMail.RELAYED.stream().filter(r -> r.recipients().contains("dana@client-firm.example")).reduce((a, b) -> b).orElseThrow();
    }

    private static String header(String raw, String name) {
        for (String line : raw.substring(0, raw.indexOf("\r\n\r\n")).split("\r\n")) {
            if (line.regionMatches(true, 0, name + ":", 0, name.length() + 1)) return line.substring(name.length() + 1).trim();
        }
        return null;
    }

    private ResultActions inbound(Map<String, Object> mail) throws Exception {
        return mvc.perform(post("/internal/v1/inbound-mail").header("Authorization", INTERNAL)
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(mail)));
    }

    private Map<String, Object> reply(String to, String body, boolean authentic) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("rawSha256", null);
        m.put("messageId", "<" + UUID.randomUUID() + "@client-firm.example>");
        m.put("recipients", List.of(to));
        m.put("fromAddress", "dana@client-firm.example");
        m.put("fromName", "Dana Client");
        m.put("subject", "Re: Senior Welder");
        m.put("receivedAt", Instant.now().toString());
        m.put("textBody", body);
        m.put("autoSubmitted", false);
        m.put("bounce", false);
        m.put("auth", authentic
                ? Map.of("spf", "pass", "dkim", "pass", "dmarc", "pass", "aligned", true)
                : Map.of("spf", "none", "dkim", "none", "dmarc", "none", "aligned", false));
        return m;
    }

    /** What the AI worker would post back for the reply's proposal. */
    private void propose(UUID tenant, String mailId, String output) throws Exception {
        String artifact = db.queryForObject("SELECT proposal_artifact_id::text FROM mail_messages WHERE id = ?::uuid", String.class, mailId);
        mvc.perform(post("/internal/v1/ai-artifacts/{id}/result", artifact).header("Authorization", INTERNAL)
                        .header(TENANT, tenant.toString()).contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("outputText", output, "modelVersion", "stub", "promptVersion", "reply-decision-v1"))))
                .andExpect(status().isOk());
    }

    private boolean replyWaiting(UUID tenant, String sub) throws Exception {
        return call(mvc.perform(as(get("/api/v1/submittals/{id}", sub), tenant)).andExpect(status().isOk())).get("replyWaiting").asBoolean();
    }

    @Test
    void sendsASignedSubmittalAndCapturesTheConfirmedReply() throws Exception {
        UUID tenant = UUID.randomUUID();
        String domain = verifiedFirm(tenant);
        String[] s = submittal(tenant);
        TestMail.Relayed sent = send(tenant, s[0], s[1]);
        String raw = sent.text();

        // DKIM aligned to the agency's domain, checked against the key it published.
        List<SignatureRecord> sigs = new DKIMVerifier((method, selector, token) -> TestMail.TXT.getOrDefault(selector + "._domainkey." + token, List.of()))
                .verify(new ByteArrayInputStream(sent.raw()));
        assertThat(sigs).hasSize(1);
        assertThat(sigs.get(0).getDToken().toString()).isEqualTo(domain);
        assertThat(header(raw, "From")).isEqualTo("Sam Lee <sam@reply." + domain + ">");
        String replyTo = header(raw, "Reply-To");
        assertThat(replyTo).matches("s-[a-z2-7]{32}@reply\\." + java.util.regex.Pattern.quote(domain));
        assertThat(raw).contains("filename=cv.pdf");
        assertThat(sent.envelopeFrom()).isEqualTo("bounces@reply." + domain);
        // The recruiter's copy: no Reply-To, from an address Insyght refuses, with the link back.
        TestMail.Relayed copy = TestMail.RELAYED.stream().filter(r -> r.recipients().contains("sam@" + domain)).findFirst().orElseThrow();
        assertThat(header(copy.text(), "Reply-To")).isNull();
        assertThat(header(copy.text(), "From")).contains("no-reply@reply." + domain);
        assertThat(copy.text()).contains("https://app.insyght-test.net/recruiter/submittals/replies");
        // Approving the preview submitted it.
        assertThat(db.queryForObject("SELECT status FROM submittals WHERE id = ?::uuid", String.class, s[0])).isEqualTo("CLIENT_REVIEWING");
        assertThat(replyWaiting(tenant, s[0])).isFalse();

        // Inbound: the token address is known, no-reply and strangers are not.
        assertThat(accepts(replyTo)).isTrue();
        assertThat(accepts("no-reply@reply." + domain)).isFalse();
        assertThat(accepts("s-unknowntoken@reply." + domain)).isFalse();
        assertThat(accepts("anyone@" + domain)).isFalse();

        String mailId = call(inbound(reply(replyTo, "Thanks. We would like to interview them on Tuesday.", true))
                .andExpect(status().isOk()).andExpect(jsonPath("$.route").value("THREAD"))).get("id").asText();
        assertThat(replyWaiting(tenant, s[0])).isTrue();
        propose(tenant, mailId, "{\"decision\":\"INTERVIEW\",\"passReason\":null,\"confidence\":0.95,"
                + "\"span\":\"We would like to interview them on Tuesday.\"}");
        JsonNode open = call(mvc.perform(as(get("/api/v1/mail/inbound"), tenant)).andExpect(status().isOk()));
        assertThat(open).hasSize(1);
        assertThat(open.get(0).get("oneClick").asBoolean()).isTrue();
        assertThat(open.get(0).get("proposal").get("span").asText()).isEqualTo("We would like to interview them on Tuesday.");

        postJson(post("/api/v1/mail/inbound/{id}/confirm", mailId), tenant, Map.of("decision", "INTERVIEW", "reviewed", false))
                .andExpect(status().isOk()).andExpect(jsonPath("$.resolution").value("CONFIRMED"));
        assertThat(db.queryForObject("SELECT status FROM submittals WHERE id = ?::uuid", String.class, s[0])).isEqualTo("INTERVIEW");
        // The same follow-through a shortlist link answer gets: a booking step and a candidate update draft.
        assertThat(db.queryForObject("SELECT count(*) FROM next_steps WHERE source_key = ?", Integer.class,
                "shortlist-interview:" + s[0])).isEqualTo(1);
        assertThat(db.queryForObject("SELECT count(*) FROM ai_artifacts WHERE kind = 'CANDIDATE_UPDATE' AND tenant_id = ?::uuid",
                Integer.class, tenant.toString())).isEqualTo(1);
        JsonNode decisions = call(mvc.perform(as(get("/api/v1/submittals/{id}/decisions", s[0]), tenant)));
        assertThat(decisions.get(0).get("channel").asText()).isEqualTo("thread_reply");
        // A second confirm of the same reply is refused.
        postJson(post("/api/v1/mail/inbound/{id}/confirm", mailId), tenant, Map.of("decision", "PASS", "reviewed", true))
                .andExpect(status().isConflict());

        // The recruiter replies from Insyght on the same thread and token.
        String thread = call(mvc.perform(as(get("/api/v1/submittals/{id}/mail/threads", s[0]), tenant))).get(0).get("id").asText();
        postJson(post("/api/v1/mail/threads/{id}/reply", thread), tenant, Map.of("body", "Tuesday 10:00 works."))
                .andExpect(status().isCreated());
        String answer = TestMail.RELAYED.get(TestMail.RELAYED.size() - 1).text();
        assertThat(header(answer, "Reply-To")).isEqualTo(replyTo);
        assertThat(header(answer, "In-Reply-To")).isNotBlank();
        assertThat(header(answer, "Subject")).startsWith("Re:");

        // Capture audit.
        String csv = mvc.perform(as(get("/api/v1/mail/decisions/export.csv"), tenant)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertThat(csv).startsWith(DecisionAuditExport.HEADER);
        assertThat(csv).contains(s[0] + ",").contains(",INTERVIEW,thread_reply,").contains(",true,false");
    }

    private boolean accepts(String address) throws Exception {
        return mvc.perform(post("/internal/v1/inbound-mail/recipients").header("Authorization", INTERNAL)
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(Map.of("address", address))))
                .andReturn().getResponse().getStatus() == 200;
    }

    @Test
    void onlyThePreviewedEmailCanBeSent() throws Exception {
        UUID tenant = UUID.randomUUID();
        verifiedFirm(tenant);
        String[] s = submittal(tenant);
        TestMail.cv(tenant, UUID.fromString(s[1]), new ResumeFiles.ResumeFile("cv.pdf", "application/pdf", "%PDF".getBytes(StandardCharsets.US_ASCII)));
        JsonNode preview = call(postJson(post("/api/v1/submittals/{id}/mail/preview", s[0]), tenant, email("First draft"))
                .andExpect(status().isOk()));
        Map<String, Object> edited = email("Edited after the preview");
        edited.put("approved", true);
        edited.put("approvalToken", preview.get("approvalToken").asText());
        postJson(post("/api/v1/submittals/{id}/mail/send", s[0]), tenant, edited)
                .andExpect(status().isConflict()).andExpect(jsonPath("$.error.code").value("MAIL_PREVIEW_MISMATCH"));
        Map<String, Object> noToken = email("First draft");
        noToken.put("approved", true);
        postJson(post("/api/v1/submittals/{id}/mail/send", s[0]), tenant, noToken).andExpect(status().isConflict());
        assertThat(TestMail.RELAYED).isEmpty();
        assertThat(db.queryForObject("SELECT status FROM submittals WHERE id = ?::uuid", String.class, s[0])).isEqualTo("AWAITING_APPROVAL");
    }

    @Test
    void nothingIsSentUntilTheDomainIsVerifiedAndAFailedRelayRecordsNothing() throws Exception {
        UUID tenant = UUID.randomUUID();
        String domain = "pending-" + tenant.toString().substring(0, 8) + ".co.uk";
        JsonNode d = call(postJson(post("/api/v1/mail/domain"), tenant, Map.of("domain", domain)).andExpect(status().isCreated()));
        assertThat(d.toString()).doesNotContain("PRIVATE").doesNotContain("v1:");
        assertThat(d.get("records")).hasSize(4);
        String[] s = submittal(tenant);
        postJson(post("/api/v1/submittals/{id}/mail/preview", s[0]), tenant, email("x"))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.error.code").value("MAIL_DOMAIN_NOT_VERIFIED"));
        // Only the MX is published: verification fails and says which records are wrong.
        TestMail.MX.put("reply." + domain, List.of("mx.insyght-test.net"));
        JsonNode checked = call(postJson(post("/api/v1/mail/domain/verify"), tenant, Map.of()).andExpect(status().isOk()));
        assertThat(checked.get("status").asText()).isEqualTo("FAILED");
        assertThat(checked.get("records").get(0).get("ok").asBoolean()).isTrue();
        assertThat(checked.get("records").get(2).get("ok").asBoolean()).isFalse();

        UUID other = UUID.randomUUID();
        verifiedFirm(other);
        String[] o = submittal(other);
        TestMail.relayDown = true;
        TestMail.cv(other, UUID.fromString(o[1]), new ResumeFiles.ResumeFile("cv.pdf", "application/pdf", "%PDF".getBytes(StandardCharsets.US_ASCII)));
        JsonNode preview = call(postJson(post("/api/v1/submittals/{id}/mail/preview", o[0]), other, email("Hello")).andExpect(status().isOk()));
        Map<String, Object> send = email("Hello");
        send.put("approved", true);
        send.put("approvalToken", preview.get("approvalToken").asText());
        postJson(post("/api/v1/submittals/{id}/mail/send", o[0]), other, send).andExpect(status().isBadGateway());
        assertThat(db.queryForObject("SELECT count(*) FROM mail_threads WHERE submittal_id = ?::uuid", Integer.class, o[0])).isZero();
        assertThat(db.queryForObject("SELECT status FROM submittals WHERE id = ?::uuid", String.class, o[0])).isEqualTo("AWAITING_APPROVAL");
    }

    @Test
    void aDomainVerifiedByOneFirmCannotBeTakenByAnother() throws Exception {
        UUID a = UUID.randomUUID();
        String domain = verifiedFirm(a);
        UUID b = UUID.randomUUID();
        postJson(post("/api/v1/mail/domain"), b, Map.of("domain", domain))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.error.code").value("MAIL_DOMAIN_TAKEN"));
        postJson(post("/api/v1/mail/domain"), b, Map.of("domain", "reply." + domain)).andExpect(status().isConflict());
        for (String bad : List.of("*.evil.co.uk", "insyght.app", "mail.insyght.app", "10.0.0.1", "localhost")) {
            postJson(post("/api/v1/mail/domain"), b, Map.of("domain", bad)).andExpect(status().isBadRequest());
        }
        // A recruiter may read the domain but not change it.
        mvc.perform(as(post("/api/v1/mail/domain/verify"), a).header("X-Jobocate-Roles", "RECRUITER")).andExpect(status().isForbidden());
        mvc.perform(as(delete("/api/v1/mail/domain"), a).header("X-Jobocate-Roles", "RECRUITER")).andExpect(status().isForbidden());
        mvc.perform(as(get("/api/v1/mail/domain"), a).header("X-Jobocate-Roles", "RECRUITER")).andExpect(status().isOk());
        // The copy goes only to the agency's own mailbox.
        postJson(put("/api/v1/mail/sender"), a, Map.of("localPart", "sam", "displayName", "Sam", "copyTo", "sam@gmail.com"))
                .andExpect(status().isBadRequest());
        postJson(put("/api/v1/mail/sender"), a, Map.of("localPart", "decisions", "displayName", "Sam")).andExpect(status().isBadRequest());
    }

    @Test
    void aReplyIsRoutedOnlyWithinTheFirmItsAddressBelongsTo() throws Exception {
        UUID a = UUID.randomUUID();
        String domainA = verifiedFirm(a);
        UUID b = UUID.randomUUID();
        String domainB = verifiedFirm(b);
        String[] s = submittal(a);
        String replyTo = header(send(a, s[0], s[1]).text(), "Reply-To");
        // One message to two firms is refused (defence in depth behind the SMTP service's rule).
        Map<String, Object> both = reply(replyTo, "Interview please", true);
        both.put("recipients", List.of(replyTo, "decisions@reply." + domainB));
        inbound(both).andExpect(status().isConflict());
        // A's token on B's reply host is unknown.
        inbound(reply(replyTo.replace(domainA, domainB), "Interview please", true)).andExpect(status().isNotFound());
        String mailId = call(inbound(reply(replyTo, "Interview please", true)).andExpect(status().isOk())).get("id").asText();
        // Firm B can neither see nor confirm A's reply.
        assertThat(call(mvc.perform(as(get("/api/v1/mail/inbound"), b)))).isEmpty();
        postJson(post("/api/v1/mail/inbound/{id}/confirm", mailId), b, Map.of("decision", "INTERVIEW", "reviewed", true))
                .andExpect(status().isNotFound());
        // The same message again is a duplicate, not a second reply.
        Map<String, Object> again = reply(replyTo, "Interview please", true);
        again.put("messageId", db.queryForObject("SELECT message_id FROM mail_messages WHERE id = ?::uuid", String.class, mailId));
        inbound(again).andExpect(status().isOk()).andExpect(jsonPath("$.duplicate").value(true));
    }

    @Test
    void anUnverifiedSenderNeedsTheFullReviewAndAnAcknowledgement() throws Exception {
        UUID tenant = UUID.randomUUID();
        verifiedFirm(tenant);
        String[] s = submittal(tenant);
        String replyTo = header(send(tenant, s[0], s[1]).text(), "Reply-To");
        String mailId = call(inbound(reply(replyTo, "We pass, the rate is too high.", false))).get("id").asText();
        propose(tenant, mailId, "{\"decision\":\"PASS\",\"passReason\":\"PAY\",\"confidence\":0.97,\"span\":\"the rate is too high.\"}");
        JsonNode m = call(mvc.perform(as(get("/api/v1/mail/inbound"), tenant))).get(0);
        assertThat(m.get("oneClick").asBoolean()).isFalse();
        assertThat(m.get("authWarning").asText()).isEqualTo("unverified");
        postJson(post("/api/v1/mail/inbound/{id}/confirm", mailId), tenant, Map.of("decision", "PASS", "reviewed", false))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.error.code").value("MAIL_REVIEW_REQUIRED"));
        postJson(post("/api/v1/mail/inbound/{id}/confirm", mailId), tenant, Map.of("decision", "PASS", "reviewed", true))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.error.code").value("MAIL_REVIEW_REQUIRED"));
        postJson(post("/api/v1/mail/inbound/{id}/confirm", mailId), tenant, Map.of("reviewed", true, "warningAcknowledged", true))
                .andExpect(status().isBadRequest());
        postJson(post("/api/v1/mail/inbound/{id}/confirm", mailId), tenant,
                Map.of("decision", "PASS", "passReason", "PAY", "reviewed", true, "warningAcknowledged", true))
                .andExpect(status().isOk());
        assertThat(db.queryForObject("SELECT pass_reason FROM submittals WHERE id = ?::uuid", String.class, s[0])).isEqualTo("PAY");
    }

    @Test
    void aProposalWhoseQuoteIsNotInTheMailIsDowngraded() throws Exception {
        UUID tenant = UUID.randomUUID();
        verifiedFirm(tenant);
        String[] s = submittal(tenant);
        String replyTo = header(send(tenant, s[0], s[1]).text(), "Reply-To");
        String mailId = call(inbound(reply(replyTo, "Let me think about it.", true))).get("id").asText();
        propose(tenant, mailId, "{\"decision\":\"INTERVIEW\",\"confidence\":0.99,\"span\":\"Yes, book them in\"}");
        JsonNode m = call(mvc.perform(as(get("/api/v1/mail/inbound"), tenant))).get(0);
        assertThat(m.get("proposal").get("span").isNull()).isTrue();
        assertThat(m.get("proposal").get("confidence").asDouble()).isEqualTo(0.5);
        assertThat(m.get("oneClick").asBoolean()).isFalse();
    }

    @Test
    void autoRepliesAndBouncesAreNeverDecisionsAndDoNotHoldChases() throws Exception {
        UUID tenant = UUID.randomUUID();
        String domain = verifiedFirm(tenant);
        String[] s = submittal(tenant);
        String replyTo = header(send(tenant, s[0], s[1]).text(), "Reply-To");
        Map<String, Object> ooo = reply(replyTo, "I am out of the office until Monday.", true);
        ooo.put("autoSubmitted", true);
        inbound(ooo).andExpect(status().isOk());
        Map<String, Object> bounce = reply("bounces@reply." + domain, "Delivery failed", false);
        bounce.put("bounce", true);
        inbound(bounce).andExpect(status().isOk()).andExpect(jsonPath("$.route").value("REVIEW"));
        assertThat(call(mvc.perform(as(get("/api/v1/mail/inbound"), tenant)))).isEmpty();
        assertThat(db.queryForObject("SELECT count(*) FROM ai_artifacts WHERE kind = 'CLIENT_REPLY_DECISION' AND tenant_id = ?::uuid",
                Integer.class, tenant.toString())).isZero();
        assertThat(replyWaiting(tenant, s[0])).isFalse();
    }

    @Test
    void noChaseAfterARecordedDecisionOrALoggedCall() throws Exception {
        UUID tenant = UUID.randomUUID();
        verifiedFirm(tenant);
        String[] s = submittal(tenant);
        send(tenant, s[0], s[1]);
        assertThat(replyWaiting(tenant, s[0])).isFalse();
        postJson(post("/api/v1/submittals/{id}/calls", s[0]), tenant, Map.of("note", "Dana will call back after the panel meets"))
                .andExpect(status().isCreated());
        assertThat(replyWaiting(tenant, s[0])).isTrue();
        // The call's decision arrives by phone: the call is resolved, and the decision still holds chases.
        postJson(post("/api/v1/submittals/{id}/decisions", s[0]), tenant,
                Map.of("decision", "QUESTION", "note", "Wants the notice period", "channel", "phone")).andExpect(status().isCreated());
        assertThat(db.queryForObject("SELECT count(*) FROM mail_messages WHERE submittal_id = ?::uuid AND route = 'CALL' AND resolution IS NULL",
                Integer.class, s[0])).isZero();
        assertThat(replyWaiting(tenant, s[0])).isTrue();
        // Once the recruiter answers from Insyght, a chase may be suggested again.
        String thread = call(mvc.perform(as(get("/api/v1/submittals/{id}/mail/threads", s[0]), tenant))).get(0).get("id").asText();
        postJson(post("/api/v1/mail/threads/{id}/reply", thread), tenant, Map.of("body", "Four weeks."))
                .andExpect(status().isCreated());
        assertThat(replyWaiting(tenant, s[0])).isFalse();
    }

    @Test
    void twoPeopleConfirmingTheSameReplyRecordOneDecision() throws Exception {
        UUID tenant = UUID.randomUUID();
        verifiedFirm(tenant);
        String[] s = submittal(tenant);
        String replyTo = header(send(tenant, s[0], s[1]).text(), "Reply-To");
        String mailId = call(inbound(reply(replyTo, "Not for us.", true))).get("id").asText();
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            List<Callable<Integer>> both = new ArrayList<>();
            for (String d : List.of("PASS", "INTERVIEW")) {
                both.add(() -> postJson(post("/api/v1/mail/inbound/{id}/confirm", mailId), tenant,
                        Map.of("decision", d, "reviewed", true)).andReturn().getResponse().getStatus());
            }
            List<Integer> codes = new ArrayList<>();
            for (Future<Integer> f : pool.invokeAll(both)) codes.add(f.get());
            assertThat(codes).containsExactlyInAnyOrder(200, 409);
        } finally {
            pool.shutdown();
        }
        assertThat(db.queryForObject("SELECT count(*) FROM submittal_decisions WHERE submittal_id = ?::uuid", Integer.class, s[0]))
                .isEqualTo(1);
        String decided = db.queryForObject("SELECT decision FROM submittal_decisions WHERE submittal_id = ?::uuid", String.class, s[0]);
        assertThat(db.queryForObject("SELECT status FROM submittals WHERE id = ?::uuid", String.class, s[0]))
                .isEqualTo("PASS".equals(decided) ? "CLIENT_PASSED" : "INTERVIEW");
    }

    @Test
    void aWrongMatchIsFlaggedAndTheReplyGoesBackForReassignment() throws Exception {
        UUID tenant = UUID.randomUUID();
        verifiedFirm(tenant);
        String[] s = submittal(tenant);
        String replyTo = header(send(tenant, s[0], s[1]).text(), "Reply-To");
        String mailId = call(inbound(reply(replyTo, "Interview please", true))).get("id").asText();
        postJson(post("/api/v1/mail/inbound/{id}/confirm", mailId), tenant, Map.of("decision", "INTERVIEW", "reviewed", true))
                .andExpect(status().isOk());
        String decision = call(mvc.perform(as(get("/api/v1/submittals/{id}/decisions", s[0]), tenant))).get(0).get("id").asText();
        postJson(post("/api/v1/mail/decisions/{id}/wrong-match", decision), tenant, Map.of("note", "Was about another person"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.wrongMatch").value(true));
        assertThat(call(mvc.perform(as(get("/api/v1/mail/inbound"), tenant)))).hasSize(1);
        String csv = mvc.perform(as(get("/api/v1/mail/decisions/export.csv"), tenant)).andReturn().getResponse().getContentAsString();
        assertThat(csv.strip()).endsWith(",true");
    }

    @Test
    void bodiesArePurgedAfterRetentionButDecisionsStay() throws Exception {
        UUID tenant = UUID.randomUUID();
        verifiedFirm(tenant);
        String[] s = submittal(tenant);
        String replyTo = header(send(tenant, s[0], s[1]).text(), "Reply-To");
        String mailId = call(inbound(reply(replyTo, "Interview please", true))).get("id").asText();
        postJson(post("/api/v1/mail/inbound/{id}/confirm", mailId), tenant, Map.of("decision", "INTERVIEW", "reviewed", true))
                .andExpect(status().isOk());
        db.update("UPDATE mail_messages SET at = now() - interval '91 days' WHERE submittal_id = ?::uuid", UUID.fromString(s[0]));
        retention.purge(Instant.now().minus(java.time.Duration.ofDays(90)));
        assertThat(db.queryForObject("SELECT count(*) FROM mail_messages WHERE submittal_id = ?::uuid AND body_text IS NOT NULL",
                Integer.class, s[0])).isZero();
        assertThat(db.queryForObject("SELECT count(*) FROM mail_messages WHERE submittal_id = ?::uuid AND body_purged_at IS NOT NULL",
                Integer.class, s[0])).isGreaterThanOrEqualTo(2);
        assertThat(db.queryForObject("SELECT count(*) FROM submittal_decisions WHERE submittal_id = ?::uuid", Integer.class, s[0])).isEqualTo(1);
    }

    @Test
    void erasingThePersonRemovesTheirThreadsMailAndProposals() throws Exception {
        UUID tenant = UUID.randomUUID();
        verifiedFirm(tenant);
        String[] s = submittal(tenant);
        String replyTo = header(send(tenant, s[0], s[1]).text(), "Reply-To");
        inbound(reply(replyTo, "Interview please", true)).andExpect(status().isOk());
        postJson(post("/api/v1/submittals/{id}/calls", s[0]), tenant, Map.of("note", "Spoke to Dana")).andExpect(status().isCreated());
        // Another person's thread in the same firm is untouched.
        String[] other = submittal(tenant);
        send(tenant, other[0], other[1]);

        erasure.erase(tenant, UUID.fromString(s[1]));
        assertThat(db.queryForObject("SELECT count(*) FROM mail_threads WHERE submittal_id = ?::uuid", Integer.class, s[0])).isZero();
        assertThat(db.queryForObject("SELECT count(*) FROM mail_messages WHERE tenant_id = ?::uuid AND (submittal_id = ?::uuid"
                + " OR body_text LIKE 'Interview please%')", Integer.class, tenant.toString(), s[0])).isZero();
        assertThat(db.queryForObject("SELECT count(*) FROM ai_artifacts WHERE tenant_id = ?::uuid AND kind = 'CLIENT_REPLY_DECISION'",
                Integer.class, tenant.toString())).isZero();
        assertThat(db.queryForObject("SELECT count(*) FROM mail_threads WHERE submittal_id = ?::uuid", Integer.class, other[0])).isEqualTo(1);
    }

    // ---- IATS-273 review follow-ups ----

    @Autowired org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate named;
    @Autowired MailSettings settings;

    @Test
    void aReplyFromAnotherAddressNeedsReviewEvenWhenItPassesDmarc() throws Exception {
        UUID tenant = UUID.randomUUID();
        verifiedFirm(tenant);
        String[] s = submittal(tenant);
        String replyTo = header(send(tenant, s[0], s[1]).text(), "Reply-To");
        Map<String, Object> other = reply(replyTo, "We would like to interview them.", true);
        other.put("fromAddress", "someone.else@client-firm.example");
        String mailId = call(inbound(other)).get("id").asText();
        propose(tenant, mailId, "{\"decision\":\"INTERVIEW\",\"confidence\":0.97,\"span\":\"We would like to interview them.\"}");
        JsonNode m = call(mvc.perform(as(get("/api/v1/mail/inbound"), tenant))).get(0);
        assertThat(m.get("authWarning").asText()).isEqualTo("different_sender");
        assertThat(m.get("oneClick").asBoolean()).isFalse();
        postJson(post("/api/v1/mail/inbound/{id}/confirm", mailId), tenant, Map.of("decision", "INTERVIEW", "reviewed", false))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.error.code").value("MAIL_REVIEW_REQUIRED"));
        postJson(post("/api/v1/mail/inbound/{id}/confirm", mailId), tenant, Map.of("decision", "INTERVIEW", "reviewed", true))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.error.code").value("MAIL_REVIEW_REQUIRED"));
        postJson(post("/api/v1/mail/inbound/{id}/confirm", mailId), tenant,
                Map.of("decision", "INTERVIEW", "reviewed", true, "warningAcknowledged", true)).andExpect(status().isOk());
        // Precedence: a failed check stays "failed".
        assertThat(InboundMailService.senderWarning("failed", true, "a@b.example", "c@d.example")).isEqualTo("failed");
        assertThat(InboundMailService.senderWarning("unverified", true, "a@b.example", "c@d.example")).isEqualTo("unverified");
        assertThat(InboundMailService.senderWarning(null, true, "A@b.example", "a@B.example")).isNull();
        assertThat(InboundMailService.senderWarning(null, true, "a@b.example", null)).isEqualTo("different_sender");
    }

    @Test
    void theReplyTextNeverReachesTheOutboxAndOnlyTheWorkerCanFetchIt() throws Exception {
        UUID tenant = UUID.randomUUID();
        verifiedFirm(tenant);
        String[] s = submittal(tenant);
        String replyTo = header(send(tenant, s[0], s[1]).text(), "Reply-To");
        String mailId = call(inbound(reply(replyTo, "SECRET-BODY-MARKER we pass", true))).get("id").asText();
        String artifact = db.queryForObject("SELECT proposal_artifact_id::text FROM mail_messages WHERE id = ?::uuid", String.class, mailId);
        String payload = db.queryForObject(
                "SELECT payload::text FROM application_event_outbox WHERE aggregate_id = ?::uuid AND event_type = 'ai.artifact.requested'",
                String.class, artifact);
        assertThat(payload).doesNotContain("SECRET-BODY-MARKER").doesNotContain("\"inputs\"");
        mvc.perform(get("/internal/v1/ai-artifacts/{id}/inputs", artifact).header("Authorization", INTERNAL).header(TENANT, tenant.toString()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.inputs.body").value("SECRET-BODY-MARKER we pass"));
        mvc.perform(get("/internal/v1/ai-artifacts/{id}/inputs", artifact).header("Authorization", INTERNAL)
                        .header(TENANT, UUID.randomUUID().toString()))
                .andExpect(status().isNotFound()).andExpect(jsonPath("$.error.code").value("AI_ARTIFACT_NOT_FOUND"));
        mvc.perform(get("/internal/v1/ai-artifacts/{id}/inputs", artifact).header(TENANT, tenant.toString()))
                .andExpect(status().is4xxClientError());
        propose(tenant, mailId, "{\"decision\":\"PASS\",\"confidence\":0.9,\"span\":null}");
        mvc.perform(get("/internal/v1/ai-artifacts/{id}/inputs", artifact).header("Authorization", INTERNAL).header(TENANT, tenant.toString()))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.error.code").value("AI_ARTIFACT_NOT_PENDING"));

        // The public artifact API neither shows nor changes a reply proposal.
        mvc.perform(as(get("/api/v1/ai-artifacts/{id}", artifact), tenant)).andExpect(status().isNotFound());
        for (String action : List.of("approve", "reject", "archive")) {
            postJson(post("/api/v1/ai-artifacts/{id}/" + action, artifact), tenant, Map.of()).andExpect(status().isNotFound());
        }
        assertThat(call(mvc.perform(as(get("/api/v1/ai-artifacts").param("kind", "CLIENT_REPLY_DECISION"), tenant)))).isEmpty();
        assertThat(call(mvc.perform(as(get("/api/v1/ai-artifacts").param("subject_type", "INBOUND_MAIL")
                .param("subject_id", mailId), tenant)))).isEmpty();
        assertThat(call(mvc.perform(as(get("/api/v1/ai-artifacts").param("mine_for_user", USER), tenant)))
                .findValues("kind").stream().map(JsonNode::asText)).doesNotContain("CLIENT_REPLY_DECISION");
        postJson(post("/api/v1/ai-artifacts"), tenant, Map.of("kind", "CLIENT_REPLY_DECISION", "subjectEntityType", "INBOUND_MAIL",
                "subjectEntityId", mailId)).andExpect(status().isNotFound());
        postJson(post("/api/v1/ai-artifacts"), tenant, Map.of("kind", "CANDIDATE_SUMMARY", "subjectEntityType", "INBOUND_MAIL",
                "subjectEntityId", mailId)).andExpect(status().isNotFound());
    }

    @Test
    void hiringManagersCannotSendMailOrRecordDecisions() throws Exception {
        UUID tenant = UUID.randomUUID();
        verifiedFirm(tenant);
        String[] s = submittal(tenant);
        for (MockHttpServletRequestBuilder req : List.of(
                post("/api/v1/submittals/{id}/mail/preview", s[0]), post("/api/v1/submittals/{id}/mail/send", s[0]),
                get("/api/v1/submittals/{id}/mail/threads", s[0]), post("/api/v1/submittals/{id}/decisions", s[0]),
                get("/api/v1/submittals/{id}/decisions", s[0]), post("/api/v1/submittals/{id}/calls", s[0]),
                get("/api/v1/mail/inbound"), get("/api/v1/mail/waiting"))) {
            mvc.perform(as(req, tenant).header("X-Jobocate-Roles", "HIRING_MANAGER").contentType(MediaType.APPLICATION_JSON)
                    .content("{}")).andExpect(status().isForbidden());
        }
        // Their read-only submittal routes still work.
        mvc.perform(as(get("/api/v1/submittals/{id}", s[0]), tenant).header("X-Jobocate-Roles", "HIRING_MANAGER"))
                .andExpect(status().isOk());
    }

    @Test
    void theCopyGoesOnlyToAnAddressOnTheDomainVerifiedNow() throws Exception {
        UUID tenant = UUID.randomUUID();
        String domain = verifiedFirm(tenant);
        String[] s = submittal(tenant);
        db.update("UPDATE agency_mail_senders SET copy_to = 'sam@old-agency.co.uk' WHERE tenant_id = ?::uuid", tenant.toString());
        TestMail.Relayed sent = send(tenant, s[0], s[1]);
        assertThat(sent.recipients()).containsExactly("dana@client-firm.example");
        assertThat(TestMail.RELAYED).hasSize(1);
        mvc.perform(as(delete("/api/v1/mail/domain"), tenant)).andExpect(status().isNoContent());
        assertThat(db.queryForObject("SELECT count(*) FROM agency_mail_senders WHERE tenant_id = ?::uuid AND copy_to IS NOT NULL",
                Integer.class, tenant.toString())).isZero();
        // A copy address needs a verified domain.
        postJson(post("/api/v1/mail/domain"), tenant, Map.of("domain", domain)).andExpect(status().isCreated());
        postJson(put("/api/v1/mail/sender"), tenant, Map.of("localPart", "sam", "displayName", "Sam", "copyTo", "sam@" + domain))
                .andExpect(status().isBadRequest());
        postJson(put("/api/v1/mail/sender"), tenant, Map.of("localPart", "sam", "displayName", "Sam")).andExpect(status().isOk());
    }

    @Test
    void theWaitingSummaryAndShortlistLinksRespectTheHold() throws Exception {
        UUID tenant = UUID.randomUUID();
        verifiedFirm(tenant);
        UUID job = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        UUID person = UUID.randomUUID();
        String app = call(postJson(post("/api/v1/applications"), tenant, new CreateApplicationRequest(job, person, null, null))).get("id").asText();
        String sub = call(postJson(post("/api/v1/submittals"), tenant, Map.of("applicationId", app, "clientId", client.toString()))).get("id").asText();
        String replyTo = header(send(tenant, sub, person.toString()).text(), "Reply-To");
        postJson(post("/api/v1/submittals/shortlists"), tenant, Map.of("jobId", job.toString(), "clientId", client.toString(),
                "contactName", "Dana", "items", List.of(Map.of("submittalId", sub, "displayName", "Sam L.")))).andExpect(status().isCreated());
        assertThat(call(mvc.perform(as(get("/api/v1/submittals/shortlists"), tenant))).get(0).get("replyWaiting").asBoolean()).isFalse();
        JsonNode before = call(mvc.perform(as(get("/api/v1/mail/waiting"), tenant)).andExpect(status().isOk()));
        assertThat(before.get("repliesWaiting").asInt()).isZero();

        inbound(reply(replyTo, "Let me check with the team.", true)).andExpect(status().isOk());
        JsonNode after = call(mvc.perform(as(get("/api/v1/mail/waiting"), tenant)));
        assertThat(after.get("repliesWaiting").asInt()).isEqualTo(1);
        assertThat(after.get("submittalIds").toString()).contains(sub);
        JsonNode link = call(mvc.perform(as(get("/api/v1/submittals/shortlists"), tenant))).get(0);
        assertThat(link.get("replyWaiting").asBoolean()).isTrue();
        assertThat(link.get("quiet").asBoolean()).isFalse();
    }

    @Test
    void erasureAlsoRemovesUnmatchedMailThatNamesThePerson() throws Exception {
        UUID tenant = UUID.randomUUID();
        String domain = verifiedFirm(tenant);
        UUID person = UUID.randomUUID();
        Map<String, Object> byName = reply("decisions@reply." + domain, "Forwarding: JOSE O'BRIEN looks good to us", true);
        Map<String, Object> byEmail = reply("decisions@reply." + domain, "See below", true);
        byEmail.put("fromAddress", "jose.obrien@personal-mail.example");
        Map<String, Object> other = reply("decisions@reply." + domain, "About Sam Lee instead", true);
        Map<String, Object> attachment = reply("decisions@reply." + domain, "CV attached", true);
        attachment.put("attachments", List.of(Map.of("filename", "José_O’Brien_CV.pdf", "contentType", "application/pdf", "size", 10)));
        for (Map<String, Object> m : List.of(byName, byEmail, other, attachment)) inbound(m).andExpect(status().isOk());

        erasure.erase(tenant, person, new CandidateErasureService.Fingerprints(
                com.jobocate.platform.privacy.NameFold.nameFingerprint(tenant, "José O’Brien"),
                com.jobocate.platform.privacy.NameFold.words("José O’Brien").size(),
                com.jobocate.platform.privacy.NameFold.emailFingerprint(tenant, "Jose.OBrien@personal-mail.example")));
        List<String> left = db.queryForList("SELECT body_text FROM mail_messages WHERE tenant_id = ?::uuid AND direction = 'INBOUND'",
                String.class, tenant.toString());
        assertThat(left).containsExactly("About Sam Lee instead");
        assertThat(db.queryForObject(
                "SELECT count(*) FROM ai_artifacts WHERE tenant_id = ?::uuid AND kind = 'CLIENT_REPLY_DECISION'", Integer.class,
                tenant.toString())).isEqualTo(1);
    }

    @Test
    void rotatingTheMailKeyResealsWithoutReRegistering() throws Exception {
        UUID tenant = UUID.randomUUID();
        verifiedFirm(tenant);
        String[] s = submittal(tenant);
        send(tenant, s[0], s[1]);
        String oldKey = "dGVzdC1vbmx5LW1haWwta2V5LTMyLWJ5dGVzLWxvbmchIQ==";
        String newKey = java.util.Base64.getEncoder().encodeToString("a-new-test-only-mail-key-32-bytes!!".getBytes(StandardCharsets.US_ASCII));
        MailSettings rotated = new MailSettings(newKey, "mx.insyght-test.net", "include:_spf.relay-test.net", "insyght.app", "",
                "insyght", oldKey);
        MailKeyRotation.Result r = new MailKeyRotation(named, rotated, false).reseal();
        assertThat(r.resealed()).isGreaterThanOrEqualTo(2);
        String dkim = db.queryForObject("SELECT dkim_private_key_enc FROM agency_mail_domains WHERE tenant_id = ?::uuid", String.class,
                tenant.toString());
        String id = db.queryForObject("SELECT id::text FROM agency_mail_domains WHERE tenant_id = ?::uuid", String.class, tenant.toString());
        // The new key alone now opens it; the old key alone does not.
        byte[] fresh = java.util.Base64.getDecoder().decode(newKey);
        assertThat(new SecretBox(fresh, MailDomainService.PURPOSE).open(dkim, tenant + "|" + id)).isNotEmpty();
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> new SecretBox(java.util.Base64.getDecoder().decode(oldKey),
                MailDomainService.PURPOSE).open(dkim, tenant + "|" + id)).isInstanceOf(java.security.GeneralSecurityException.class);
        // Running it again changes nothing.
        assertThat(new MailKeyRotation(named, rotated, false).reseal().resealed()).isZero();
        // Put this firm back on the test key so the shared context keeps working for it.
        new MailKeyRotation(named, new MailSettings(oldKey, "mx.insyght-test.net", "include:_spf.relay-test.net", "insyght.app", "",
                "insyght", newKey), false).reseal();
    }
}
