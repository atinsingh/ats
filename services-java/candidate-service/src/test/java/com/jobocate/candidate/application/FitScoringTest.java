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

    // IATS-222: critique fixes.

    @Test
    void everydayWordsDoNotCountAsSkillsButTheSkillDoes() {
        Requirements r = new Requirements(List.of("go", "rest"), List.of(), null);
        assertThat(FitService.score(r, person("I will go far. Rest of the team agreed.", null, List.of())).missingRequired())
                .containsExactly("go", "rest");
        assertThat(FitService.score(r, person("Built REST APIs in Go.", null, List.of())).missingRequired()).isEmpty();
        assertThat(FitService.score(r, person("Plain text.", null, List.of("go", "rest"))).missingRequired()).isEmpty();
    }

    @Test
    void aliasesWorkWhicheverSpellingTheOrderUsed() {
        Requirements r = new Requirements(List.of("aws", "postgres"), List.of(), null);
        assertThat(FitService.score(r, person("Ran Amazon Web Services and PostgreSQL.", null, List.of())).missingRequired())
                .isEmpty();
        Requirements cs = new Requirements(List.of("c#"), List.of(), null);
        assertThat(FitService.score(cs, person("VB.NET only.", null, List.of())).missingRequired()).containsExactly("c#");
    }

    @Test
    void unknownYearsAreNotScoredAsANo() {
        Requirements r = new Requirements(List.of("kafka"), List.of(), new BigDecimal("5"));
        assertThat(FitService.score(r, person(RESUME, null, List.of("kafka"))).score()).isEqualTo(100);
        assertThat(FitService.score(r, person(RESUME, new BigDecimal("2"), List.of("kafka"))).score()).isEqualTo(88);
    }

    @Test
    void mustHavesComeFirstAndTiesNeverFollowTheName() {
        FitResult allMust = new FitResult(UUID.fromString("00000000-0000-0000-0000-000000000002"), "Zoe", 70, "HIGH",
                List.of(), List.of(), List.of("aws"), "NOT_MET", List.of(), null);
        FitResult missingOne = new FitResult(UUID.fromString("00000000-0000-0000-0000-000000000001"), "Adam", 77, "HIGH",
                List.of(), List.of("kafka"), List.of(), "MET", List.of(), null);
        FitResult tieA = new FitResult(UUID.fromString("00000000-0000-0000-0000-000000000003"), "Aaron", 70, "HIGH",
                List.of(), List.of(), List.of("aws"), "NOT_MET", List.of(), null);
        List<FitResult> sorted = new java.util.ArrayList<>(List.of(missingOne, tieA, allMust));
        sorted.sort(FitService.ORDER);
        assertThat(sorted).extracting(FitResult::fullName).containsExactly("Zoe", "Aaron", "Adam");
    }

    @Test
    void theQuoteIsTheLineThatSaysWhatTheyDidNotTheSkillsList() {
        String text = "Sam Lee | sam@x.example\nSKILLS\nJava, Kafka\nEXPERIENCE\n- Built Kafka pipelines for 12 stores\nWrote good docs";
        assertThat(FitService.quote("kafka", text)).isEqualTo("- Built Kafka pipelines for 12 stores");
        assertThat(FitService.quote("java", text)).isEqualTo("Java, Kafka");
        // "go" is an everyday word: only Go, written as the language, is quoted.
        assertThat(FitService.quote("go", text)).isNull();
        assertThat(FitService.quote("sql", "x ".repeat(300) + "SQL " + "y ".repeat(300)))
                .contains("SQL").hasSizeLessThan(FitService.MAX_QUOTE);
    }
}
