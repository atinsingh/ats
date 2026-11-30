package com.jobocate.candidate.application;

import static org.assertj.core.api.Assertions.assertThat;

import com.jobocate.candidate.application.FitService.CandidateText;
import com.jobocate.candidate.application.FitService.FitResult;
import com.jobocate.candidate.application.FitService.Requirements;
import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** IATS-206: the scoring rules on their own, no database. */
class FitScoringTest {

    private static final String RESUME = "Senior engineer. Built services in Java and Spring Boot, deployed on k8s. "
            + "Data in Postgres. ".repeat(100);

    private static CandidateText person(String text, BigDecimal years, List<String> skills) {
        return new CandidateText(UUID.randomUUID(), "Sam Lee", "Java developer", skills, text, years);
    }

    @Test
    void matchesAliasesWithEvidenceAndListsWhatIsMissing() {
        Requirements r = new Requirements(List.of("java", "kubernetes", "kafka"), List.of("postgresql"), null);
        FitResult f = FitService.score(r, person(RESUME, null, List.of()));
        assertThat(f.matched()).extracting("skill").containsExactly("java", "kubernetes", "postgresql");
        assertThat(f.matched().get(1).evidence()).contains("k8s");
        assertThat(f.missingRequired()).containsExactly("kafka");
        // required 2 of 3 (0.7 * 2/3) + nice 1 of 1 (0.2), out of 0.9.
        assertThat(f.score()).isEqualTo(74);
    }

    @Test
    void wordsMustMatchWholeSoGoIsNotFoundInGood() {
        Requirements r = new Requirements(List.of("go"), List.of(), null);
        assertThat(FitService.score(r, person("A good team player.", null, List.of())).missingRequired())
                .containsExactly("go");
        assertThat(FitService.score(r, person("Wrote Golang services.", null, List.of())).missingRequired())
                .isEmpty();
    }

    @Test
    void parsedSkillsCountAndYearsAreMetNotMetOrUnknown() {
        Requirements r = new Requirements(List.of("kafka"), List.of(), new BigDecimal("5"));
        FitResult met = FitService.score(r, person(RESUME, new BigDecimal("8"), List.of("Kafka")));
        assertThat(met.matched().getFirst().evidence()).startsWith("Listed in parsed skills");
        assertThat(met.years()).isEqualTo("MET");
        assertThat(met.score()).isEqualTo(100);
        assertThat(met.confidence()).isEqualTo("HIGH");

        assertThat(FitService.score(r, person(RESUME, new BigDecimal("2"), List.of("kafka"))).years()).isEqualTo("NOT_MET");
        FitResult unknown = FitService.score(r, person(RESUME, null, List.of("kafka")));
        assertThat(unknown.years()).isEqualTo("UNKNOWN");
        assertThat(unknown.confidence()).isEqualTo("MEDIUM");
        assertThat(unknown.missingInformation()).contains("Years of experience not found in the resume.");
    }

    @Test
    void noReadableResumeIsLowConfidenceAndSaysSo() {
        Requirements r = new Requirements(List.of("java"), List.of(), null);
        FitResult f = FitService.score(r, person(null, null, List.of()));
        assertThat(f.matched()).hasSize(1); // found in the profile headline
        assertThat(f.confidence()).isEqualTo("LOW");
        assertThat(f.missingInformation()).contains("No readable resume; scored from the profile only.");
    }
}
