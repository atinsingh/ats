package com.jobocate.candidate.application;

import static org.assertj.core.api.Assertions.assertThat;

import com.jobocate.candidate.application.TrustService.Job;
import com.jobocate.candidate.application.TrustService.Signal;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** IATS-230: the same person's resumes disagreeing about when they worked somewhere. */
class WorkHistoryTrustTest {

    private static final UUID R1 = UUID.randomUUID(), R2 = UUID.randomUUID();

    private static int ym(int year, int month) {
        return year * 12 + month - 1;
    }

    @Test
    void aShiftOfSixMonthsOrMoreBetweenResumesIsFlaggedOnce() {
        List<Signal> s = TrustService.changedWorkHistory(List.of(
                new Job(R1, null, "acme staffing", "Acme Staffing Inc.", ym(2019, 1), ym(2022, 3)),
                new Job(R2, null, "acme staffing", "Acme Staffing", ym(2017, 6), ym(2022, 3)),
                new Job(R2, null, "globex", "Globex", ym(2022, 4), null)));
        assertThat(s).hasSize(1);
        assertThat(s.getFirst().code()).isEqualTo("CHANGED_WORK_HISTORY");
        assertThat(s.getFirst().severity()).isEqualTo("medium");
        assertThat(s.getFirst().reason()).contains("Acme Staffing").contains("Jan 2019").contains("Jun 2017");
    }

    @Test
    void smallTidyingAndASingleResumeAreQuiet() {
        assertThat(TrustService.changedWorkHistory(List.of(
                new Job(R1, null, "acme", "Acme", ym(2019, 1), ym(2022, 3)),
                new Job(R2, null, "acme", "Acme", ym(2019, 3), ym(2022, 1))))).isEmpty();
        // Two jobs at the same employer on one resume are not a contradiction.
        assertThat(TrustService.changedWorkHistory(List.of(
                new Job(R1, null, "acme", "Acme", ym(2015, 1), ym(2016, 1)),
                new Job(R1, null, "acme", "Acme", ym(2019, 1), null)))).isEmpty();
        // A job still open on one resume and closed on a later one is normal.
        assertThat(TrustService.changedWorkHistory(List.of(
                new Job(R1, null, "acme", "Acme", ym(2019, 1), null),
                new Job(R2, null, "acme", "Acme", ym(2019, 1), ym(2024, 5))))).isEmpty();
    }
}
