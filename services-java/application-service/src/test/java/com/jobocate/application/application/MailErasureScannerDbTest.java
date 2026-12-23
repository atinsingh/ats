package com.jobocate.application.application;

import static org.assertj.core.api.Assertions.assertThat;

import com.jobocate.application.IntegrationTestBase;
import com.jobocate.application.application.CandidateErasureService.Fingerprints;
import com.jobocate.platform.privacy.NameFold;
import java.lang.reflect.RecordComponent;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

/** IATS-273: the scanner acts on what a row holds when it is changed, and keeps no text in its plans. */
class MailErasureScannerDbTest extends IntegrationTestBase {

    static final NameFold.Fingerprinter KEY = NameFold.Fingerprinter.fromBase64("dGVzdC1vbmx5LWVyYXN1cmUta2V5LTMyLWJ5dGVzLWxvbmch");

    @Autowired MailErasureScanner scanner;
    @Autowired JdbcTemplate db;

    private static Fingerprints janeDoe(UUID tenant) {
        List<String> w = NameFold.words("Jane Doe");
        return new Fingerprints(KEY.kid(), KEY.words(tenant, w), 2, KEY.firstLast(tenant, "jane", "doe"),
                KEY.email(tenant, "jane.doe@personal-mail.example"), false);
    }

    private UUID mail(UUID tenant, String body) {
        UUID id = UUID.randomUUID();
        db.update("INSERT INTO mail_messages (id, tenant_id, direction, route, body_text, at, proposal_status)"
                + " VALUES (?, ?, 'INBOUND', 'FORWARDING', ?, now(), 'NONE')", id, tenant, body);
        return id;
    }

    /** A message on a call note row: claimed, so it is redacted rather than deleted. */
    private UUID thread(UUID tenant, String body) {
        UUID id = UUID.randomUUID();
        db.update("INSERT INTO mail_messages (id, tenant_id, direction, route, body_text, at, proposal_status)"
                + " VALUES (?, ?, 'INBOUND', 'CALL', ?, now(), 'NONE')", id, tenant, body);
        return id;
    }

    private String body(UUID id) {
        return db.queryForObject("SELECT body_text FROM mail_messages WHERE id = ?", String.class, id);
    }

    @Test
    void aRowChangedOrDeletedAfterPlanningIsReadAgainBeforeItIsChanged() {
        UUID tenant = UUID.randomUUID();
        UUID gone = thread(tenant, "Write to jane.doe@personal-mail.example");
        UUID moved = thread(tenant, "Write to jane.doe@personal-mail.example");
        UUID cleared = thread(tenant, "Write to jane.doe@personal-mail.example");
        MailErasureScanner.Outcome out = scanner.scan(tenant, janeDoe(tenant), () -> {
            db.update("DELETE FROM mail_messages WHERE id = ?", gone);
            db.update("UPDATE mail_messages SET body_text = 'Update: jane.doe@personal-mail.example wrote today' WHERE id = ?", moved);
            db.update("UPDATE mail_messages SET body_text = 'Nothing about anyone' WHERE id = ?", cleared);
        });
        assertThat(db.queryForObject("SELECT count(*) FROM mail_messages WHERE id = ?", Integer.class, gone)).isZero();
        assertThat(body(moved)).isEqualTo("Update: [removed] wrote today");
        assertThat(body(cleared)).isEqualTo("Nothing about anyone");
        assertThat(db.queryForObject("SELECT erasure_review FROM mail_messages WHERE id = ?", Boolean.class, cleared)).isFalse();
        assertThat(out.redacted()).isEqualTo(1);
    }

    @Test
    void aLargeFirmIsScannedInPagesAndPlansHoldNoText() {
        assertThat(Arrays.stream(MailErasureScanner.Plan.class.getRecordComponents()).map(RecordComponent::getName))
                .containsExactly("id", "kind", "threadId", "outbound", "reason");
        UUID tenant = UUID.randomUUID();
        int n = MailErasureScanner.PAGE * 2 + 37;
        List<Object[]> rows = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            rows.add(new Object[] {UUID.randomUUID(), tenant, i % 2 == 0 ? "Note " + i + " about Jane Doe" : "Note " + i});
        }
        db.batchUpdate("INSERT INTO mail_messages (id, tenant_id, direction, route, body_text, at, proposal_status)"
                + " VALUES (?, ?, 'INBOUND', 'FORWARDING', ?, now(), 'NONE')", rows);
        MailErasureScanner.Outcome out = scanner.scan(tenant, janeDoe(tenant));
        int named = (n + 1) / 2;
        // Names are never changed automatically: every one waits for review, text intact.
        assertThat(out.flagged()).isEqualTo(named);
        assertThat(out.redacted()).isZero();
        assertThat(db.queryForObject("SELECT count(*) FROM mail_messages WHERE tenant_id = ? AND body_text LIKE '%Jane Doe%'"
                + " AND erasure_review_reason = 'name_only'", Integer.class, tenant)).isEqualTo(named);
    }

    @Test
    void withoutAKeyTheScanIsSkippedAndReported() {
        MailErasureScanner keyless = new MailErasureScanner(new org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate(db),
                new com.fasterxml.jackson.databind.ObjectMapper(), "");
        UUID tenant = UUID.randomUUID();
        assertThat(keyless.scan(tenant, janeDoe(tenant)).skipped()).isTrue();
        assertThat(keyless.scan(tenant, Fingerprints.NONE).skipped()).isTrue();
        assertThat(scanner.scan(tenant, Fingerprints.NONE).skipped()).isFalse();
    }

    @Autowired com.jobocate.application.mail.MailRetentionJob retention;

    @Test
    void retentionClearsOutboxRecipientsAndDecisionNotes() {
        UUID tenant = UUID.randomUUID();
        UUID msg = mail(tenant, "old");
        UUID sub = UUID.randomUUID();
        db.update("INSERT INTO applications (id, tenant_id, job_id, candidate_profile_id, status) VALUES (?, ?, ?, ?, 'APPLIED')",
                sub, tenant, UUID.randomUUID(), UUID.randomUUID());
        db.update("INSERT INTO submittals (id, tenant_id, application_id, job_id, candidate_profile_id)"
                + " SELECT ?, tenant_id, id, job_id, candidate_profile_id FROM applications WHERE id = ?", sub, sub);
        db.update("INSERT INTO mail_outbox (id, tenant_id, mail_message_id, envelope_from, recipients, raw, created_at)"
                + " VALUES (?, ?, ?, 'b@x.example', 'dana@client-firm.example', ?, now() - interval '100 days')",
                UUID.randomUUID(), tenant, msg, "raw".getBytes(java.nio.charset.StandardCharsets.US_ASCII));
        db.update("INSERT INTO submittal_decisions (id, tenant_id, submittal_id, decision, channel, received_at, captured_at, note, previous_note)"
                + " VALUES (?, ?, ?, 'PASS', 'phone', now() - interval '100 days', now() - interval '100 days', 'n', 'p')",
                UUID.randomUUID(), tenant, sub);
        retention.purge(java.time.Instant.now().minus(java.time.Duration.ofDays(90)));
        assertThat(db.queryForObject("SELECT raw IS NULL AND recipients = '' FROM mail_outbox WHERE mail_message_id = ?", Boolean.class, msg))
                .isTrue();
        assertThat(db.queryForMap("SELECT note, previous_note FROM submittal_decisions WHERE submittal_id = ?", sub).values())
                .containsOnlyNulls();
    }
}
