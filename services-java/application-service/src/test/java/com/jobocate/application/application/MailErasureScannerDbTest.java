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

    private String body(UUID id) {
        return db.queryForObject("SELECT body_text FROM mail_messages WHERE id = ?", String.class, id);
    }

    @Test
    void aRowChangedOrDeletedAfterPlanningIsReadAgainBeforeItIsChanged() {
        UUID tenant = UUID.randomUUID();
        UUID gone = mail(tenant, "Jane Doe called");
        UUID moved = mail(tenant, "Jane Doe called");
        UUID cleared = mail(tenant, "Jane Doe called");
        MailErasureScanner.Outcome out = scanner.scan(tenant, janeDoe(tenant), () -> {
            db.update("DELETE FROM mail_messages WHERE id = ?", gone);
            db.update("UPDATE mail_messages SET body_text = 'Update: we spoke to Jane Doe today' WHERE id = ?", moved);
            db.update("UPDATE mail_messages SET body_text = 'Nothing about anyone' WHERE id = ?", cleared);
        });
        assertThat(db.queryForObject("SELECT count(*) FROM mail_messages WHERE id = ?", Integer.class, gone)).isZero();
        assertThat(body(moved)).isEqualTo("Update: we spoke to [removed] today");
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
        assertThat(out.redacted()).isEqualTo(named);
        assertThat(db.queryForObject("SELECT count(*) FROM mail_messages WHERE tenant_id = ? AND body_text LIKE '%[removed]%'"
                + " AND erasure_review_reason = 'name_only'", Integer.class, tenant)).isEqualTo(named);
        assertThat(db.queryForObject("SELECT count(*) FROM mail_messages WHERE tenant_id = ? AND body_text LIKE '%Jane Doe%'",
                Integer.class, tenant)).isZero();
    }
}
