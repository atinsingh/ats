package com.jobocate.application.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.time.LocalDate;
import org.junit.jupiter.api.Test;

/** IATS-271: the pure rules behind a client-ready shortlist pack. */
class ShortlistTextTest {

    @Test
    void contactDetailsAreFoundButYearsAndRatesAreNot() {
        assertThat(ShortlistService.hasContactDetails("Reach her at sam.l@example.test")).isTrue();
        assertThat(ShortlistService.hasContactDetails("Call +1 (416) 555-0199 any time")).isTrue();
        assertThat(ShortlistService.hasContactDetails("416.555.0199")).isTrue();
        assertThat(ShortlistService.hasContactDetails("Java 2015 - 2023, $95/hr, 12 years")).isFalse();
        assertThat(ShortlistService.hasContactDetails(null)).isFalse();
        // Split across the name and the summary, it is still a phone number.
        assertThat(ShortlistService.hasContactDetails("Sam 416 555" + "\n" + "0199 ready")).isTrue();
    }

    @Test
    void theDefaultReplyByIsTheEndOfTheSecondWeekdayFromNow() {
        // Monday 21 Dec 2026, 10:00 UTC -> end of Wednesday 23 Dec.
        assertThat(ShortlistService.defaultReplyBy(Instant.parse("2026-12-21T10:00:00Z")))
                .isEqualTo(Instant.parse("2026-12-23T23:59:59Z"));
        // Thursday -> Monday; Friday -> Tuesday; Saturday -> Tuesday.
        assertThat(ShortlistService.defaultReplyBy(Instant.parse("2026-12-24T10:00:00Z")))
                .isEqualTo(Instant.parse("2026-12-28T23:59:59Z"));
        assertThat(ShortlistService.defaultReplyBy(Instant.parse("2026-12-25T10:00:00Z")))
                .isEqualTo(Instant.parse("2026-12-29T23:59:59Z"));
        assertThat(ShortlistService.defaultReplyBy(Instant.parse("2026-12-26T10:00:00Z")))
                .isEqualTo(Instant.parse("2026-12-29T23:59:59Z"));
    }

    @Test
    void theNextBusinessDaySkipsTheWeekend() {
        assertThat(ShortlistService.nextBusinessDay(LocalDate.parse("2026-12-21"))).isEqualTo(LocalDate.parse("2026-12-22"));
        assertThat(ShortlistService.nextBusinessDay(LocalDate.parse("2026-12-25"))).isEqualTo(LocalDate.parse("2026-12-28"));
        assertThat(ShortlistService.nextBusinessDay(LocalDate.parse("2026-12-26"))).isEqualTo(LocalDate.parse("2026-12-28"));
    }
}
