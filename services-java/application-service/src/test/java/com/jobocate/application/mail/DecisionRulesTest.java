package com.jobocate.application.mail;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;

class DecisionRulesTest {

    private static Map<String, Object> auth(String spf, String dkim, String dmarc, Boolean aligned) {
        Map<String, Object> m = new HashMap<>();
        m.put("spf", spf);
        m.put("dkim", dkim);
        m.put("dmarc", dmarc);
        if (aligned != null) m.put("aligned", aligned);
        return m;
    }

    @Test
    void onlyAPositivelyAuthenticatedSenderHasNoWarning() {
        assertThat(InboundMailService.authWarning(auth("pass", "pass", "pass", false))).isNull();
        assertThat(InboundMailService.authWarning(auth("pass", "pass", "none", true))).isNull();
        assertThat(InboundMailService.authWarning(auth("pass", "pass", "none", false))).isEqualTo("unverified");
        assertThat(InboundMailService.authWarning(auth("neutral", "none", "none", null))).isEqualTo("unverified");
        assertThat(InboundMailService.authWarning(auth("temperror", "none", "none", null))).isEqualTo("unverified");
        assertThat(InboundMailService.authWarning(auth("pass", "none", "none", false))).isEqualTo("unverified");
        assertThat(InboundMailService.authWarning(auth("none", "none", "none", null))).isEqualTo("unverified");
        assertThat(InboundMailService.authWarning(null)).isEqualTo("unverified");
        assertThat(InboundMailService.authWarning(auth("fail", "none", "none", null))).isEqualTo("failed");
        assertThat(InboundMailService.authWarning(auth("none", "none", "permerror", null))).isEqualTo("failed");
        // A DMARC failure is final, whatever alignment claims.
        assertThat(InboundMailService.authWarning(auth("pass", "pass", "fail", true))).isEqualTo("failed");
        assertThat(InboundMailService.authWarning(auth("none", "none", "none", true))).isEqualTo("unverified");
    }

    @Test
    void theQueueCutIsTheNextMorningQueueInTheRecruitersZone() {
        ZoneId london = ZoneId.of("Europe/London");
        // 07:30 London: today's 08:00 queue.
        assertThat(DecisionAuditExport.nextQueue(Instant.parse("2026-12-21T07:30:00Z"), london, 8))
                .isEqualTo(Instant.parse("2026-12-21T08:00:00Z"));
        // 08:00 exactly has missed today's queue.
        assertThat(DecisionAuditExport.nextQueue(Instant.parse("2026-12-21T08:00:00Z"), london, 8))
                .isEqualTo(Instant.parse("2026-12-22T08:00:00Z"));
        // Toronto is five hours behind in winter.
        assertThat(DecisionAuditExport.nextQueue(Instant.parse("2026-12-21T14:00:00Z"), ZoneId.of("America/Toronto"), 8))
                .isEqualTo(Instant.parse("2026-12-22T13:00:00Z"));
    }

    @Test
    void theDedupKeyNeedsAMessageIdOrARealHash() {
        assertThat(InboundMailService.dedupKey(null, "nope")).isNull();
        assertThat(InboundMailService.dedupKey("<a@b>", null)).hasSize(64);
        assertThat(InboundMailService.dedupKey(null, "a".repeat(64))).hasSize(64);
    }

    @Test
    void controlCharactersCannotStopAReplyBeingStored() {
        assertThat(InboundMailService.cleanBody("a\u0000b\tc\r\nd\u0007e")).isEqualTo("ab\tc\r\nde");
        assertThat(InboundMailService.header("Re:\u0000 offer\r\n", 100)).isEqualTo("Re: offer");
    }
}
