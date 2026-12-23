package com.jobocate.application.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.time.LocalDate;
import org.junit.jupiter.api.Test;

/** IATS-271: the pure rules behind a client-ready shortlist pack. */
class ShortlistTextTest {

    @Test
    void initialsUseTheFirstAndLastName() {
        assertThat(ShortlistService.initials("Dana Carter")).isEqualTo("D. C.");
        assertThat(ShortlistService.initials("  mary ann van berg ")).isEqualTo("M. B.");
        assertThat(ShortlistService.initials("Priya S.")).isEqualTo("P. S.");
        assertThat(ShortlistService.initials("Madonna")).isEqualTo("M.");
        assertThat(ShortlistService.initials("Élodie Ørsted")).isEqualTo("É. Ø.");
    }

    @Test
    void theNameIsTakenOutOfTheSummaryWhenTheClientSeesInitials() {
        assertThat(ShortlistService.maskName("Dana Carter has led teams. DANA is free; carter's rate is $95.", "Dana Carter"))
                .isEqualTo("D. C. has led teams. D. C. is free; D. C.'s rate is $95.");
        // Whole words only: "Danalyn" and "Carterville" stay.
        assertThat(ShortlistService.maskName("Worked with Danalyn in Carterville", "Dana Carter"))
                .isEqualTo("Worked with Danalyn in Carterville");
        assertThat(ShortlistService.maskName(null, "Dana Carter")).isNull();
        assertThat(ShortlistService.maskName("Sam (S.) did it", "S.")).isEqualTo("Sam (S.) did it");
    }

    @Test
    void contactDetailsAreFoundButYearsAndRatesAreNot() {
        assertThat(ShortlistService.hasContactDetails("Reach her at sam.l@example.test")).isTrue();
        assertThat(ShortlistService.hasContactDetails("Call +1 (416) 555-0199 any time")).isTrue();
        assertThat(ShortlistService.hasContactDetails("416.555.0199")).isTrue();
        assertThat(ShortlistService.hasContactDetails("Java 2015 - 2023, $95/hr, 12 years")).isFalse();
        assertThat(ShortlistService.hasContactDetails(null)).isFalse();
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
