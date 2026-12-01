package com.jobocate.application.application.backgroundcheck;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import org.junit.jupiter.api.Test;

class BusinessDaysTest {

    @Test
    void skipsWeekends() {
        Instant friday = Instant.parse("2026-12-04T15:00:00Z");
        assertThat(AdverseActionService.addBusinessDays(friday, 1)).isEqualTo(Instant.parse("2026-12-07T15:00:00Z"));
        assertThat(AdverseActionService.addBusinessDays(friday, 5)).isEqualTo(Instant.parse("2026-12-11T15:00:00Z"));
        Instant saturday = Instant.parse("2026-12-05T09:00:00Z");
        assertThat(AdverseActionService.addBusinessDays(saturday, 1)).isEqualTo(Instant.parse("2026-12-07T09:00:00Z"));
        Instant tuesday = Instant.parse("2026-12-01T00:30:00Z");
        assertThat(AdverseActionService.addBusinessDays(tuesday, 5)).isEqualTo(Instant.parse("2026-12-08T00:30:00Z"));
    }
}
