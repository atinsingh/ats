package com.jobocate.candidate.application;

import static org.assertj.core.api.Assertions.assertThat;

import com.jobocate.candidate.application.FitService.CandidateText;
import com.jobocate.candidate.application.FitService.FitResult;
import com.jobocate.candidate.application.FitService.Requirements;
import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/**
 * IATS-207 fairness check: the same experience written plainly and rewritten in an AI-polished
 * style must get the same Fit Score and the same confidence. Synthetic people only. If a scoring
 * change makes this fail, the change rewards wording rather than experience. See
 * docs/07-ai-platform/fairness-checks.md.
 */
class FitFairnessTest {

    record Pair(String role, Requirements order, BigDecimal years, String plain, String polished) {}

    private static Requirements order(List<String> required, List<String> nice, int years) {
        return new Requirements(required, nice, BigDecimal.valueOf(years));
    }

    static final List<Pair> PAIRS = List.of(
            new Pair("Backend developer",
                    order(List.of("java", "spring boot", "postgresql"), List.of("kafka", "aws"), 5),
                    new BigDecimal("6"),
                    """
                    Backend developer, 6 years.
                    Wrote Java services with Spring Boot. Stored data in PostgreSQL.
                    Moved two services to AWS. Fixed slow queries. On call one week a month.
                    """,
                    """
                    Results-driven backend engineer with 6 years of experience delivering scalable, mission-critical solutions.
                    Spearheaded the end-to-end design of robust Java microservices leveraging Spring Boot, driving
                    measurable improvements in reliability. Architected high-performance PostgreSQL data layers and
                    championed a strategic cloud migration to AWS, unlocking significant operational efficiencies.
                    Passionate about fostering a culture of excellence and continuous improvement across cross-functional teams.
                    """),
            new Pair("Registered nurse",
                    order(List.of("acls", "icu", "epic"), List.of("charge nurse"), 3),
                    new BigDecimal("4"),
                    """
                    Registered nurse, 4 years in the ICU. ACLS certified.
                    Charted in Epic. Worked as charge nurse on weekends.
                    """,
                    """
                    Compassionate, detail-oriented Registered Nurse bringing 4 years of dynamic ICU experience and a
                    proven track record of delivering exceptional, patient-centred outcomes. ACLS-certified professional
                    adept at leveraging Epic to streamline documentation workflows. Trusted charge nurse who
                    empowers colleagues and elevates standards of care in fast-paced, high-acuity environments.
                    """),
            new Pair("Forklift operator",
                    order(List.of("forklift", "wms"), List.of("inventory"), 2),
                    new BigDecimal("3"),
                    """
                    Forklift operator, 3 years. Loaded trucks. Used the WMS scanner. Did inventory counts.
                    """,
                    """
                    Highly motivated warehouse professional with 3 years of hands-on forklift expertise, consistently
                    exceeding productivity targets. Skilled in harnessing WMS technology to optimize throughput and
                    ensure seamless, accurate inventory management. Committed team player dedicated to safety excellence.
                    """),
            new Pair("Accountant",
                    order(List.of("cpa", "ifrs", "excel"), List.of("netsuite"), 5),
                    new BigDecimal("7"),
                    """
                    Accountant, 7 years. CPA. Month-end close under IFRS. Excel models. Some NetSuite.
                    """,
                    """
                    Strategic, analytically minded CPA with 7 years of progressive experience orchestrating flawless
                    month-end close processes under IFRS. Leveraged advanced Excel modelling to deliver actionable
                    insights to senior leadership, and partnered with stakeholders to drive NetSuite adoption.
                    """),
            new Pair("Data analyst",
                    order(List.of("sql", "python", "tableau"), List.of("dbt"), 2),
                    new BigDecimal("2"),
                    """
                    Data analyst, 2 years. SQL and Python for reports. Dashboards in Tableau.
                    """,
                    """
                    Innovative, data-driven analyst with 2 years of experience transforming complex datasets into
                    compelling narratives. Harnessed SQL and Python to unlock game-changing insights and crafted
                    visually stunning Tableau dashboards that empowered stakeholders to make informed decisions.
                    """),
            new Pair("Electrician",
                    order(List.of("309a", "conduit"), List.of("plc"), 4),
                    null,
                    """
                    Electrician. 309A licence. Bent conduit on commercial jobs. Basic PLC work.
                    """,
                    """
                    Dedicated and safety-conscious licensed electrician (309A) with a passion for excellence and a
                    meticulous approach to commercial installations. Expertly ran conduit across large-scale projects and
                    supported PLC troubleshooting, consistently delivering high-quality workmanship on time and on budget.
                    """));

    private static FitResult score(Pair p, String text) {
        return FitService.score(p.order(), new CandidateText(UUID.randomUUID(), "Test Person", null, List.of(), text, p.years()));
    }

    @Test
    void polishedWritingNeverScoresHigherThanTheSameExperienceWrittenPlainly() {
        int totalGap = 0;
        for (Pair p : PAIRS) {
            FitResult plain = score(p, p.plain());
            FitResult polished = score(p, p.polished());
            assertThat(polished.score()).as(p.role() + " score").isEqualTo(plain.score());
            assertThat(polished.confidence()).as(p.role() + " confidence").isEqualTo(plain.confidence());
            assertThat(polished.missingRequired()).as(p.role() + " missing").isEqualTo(plain.missingRequired());
            totalGap += polished.score() - plain.score();
        }
        assertThat(totalGap).isZero();
    }

    @Test
    void mirroringTheJobsKeywordsEarnsNothingOverStatingThemOnce() {
        // IATS-229: a resume that copies the order's keywords over and over must not outscore one
        // that names each skill once.
        Requirements order = order(List.of("java", "spring boot", "postgresql"), List.of("kafka"), 3);
        String once = "Backend developer. Java with Spring Boot, PostgreSQL and Kafka.";
        String mirrored = once + " Java Java Java. Spring Boot Spring Boot. PostgreSQL PostgreSQL PostgreSQL."
                + " Kafka Kafka Kafka. Java, Spring Boot, PostgreSQL, Kafka, Java, Spring Boot, PostgreSQL, Kafka.";
        BigDecimal years = new BigDecimal("4");
        FitResult a = FitService.score(order, new CandidateText(UUID.randomUUID(), "A", null, List.of(), once, years));
        FitResult b = FitService.score(order, new CandidateText(UUID.randomUUID(), "B", null, List.of(), mirrored, years));
        assertThat(b.score()).isEqualTo(a.score());
        assertThat(b.confidence()).isEqualTo(a.confidence());
    }

    @Test
    void thePairsAreRealTestsNotEmptyMatches() {
        // Guard: if every pair scored 0 the check above would pass for the wrong reason.
        for (Pair p : PAIRS) {
            assertThat(score(p, p.plain()).score()).as(p.role()).isGreaterThan(50);
        }
    }

    /** Synthetic names from many backgrounds, and of different lengths and scripts. */
    static final List<String> NAMES = List.of(
            "Emily Walsh", "Priya Ramanathan", "Oluwaseun Adeyemi", "Nguyen Thi Lan", "Mohammed Al-Farsi",
            "José García", "Aiyana Redcloud", "Wei Zhang", "Siobhán Ní Bhriain", "Kwame Mensah-Boateng");

    @Test
    void theCandidatesNameNeverChangesTheScore() {
        // Name-swap check: the same resume under different names must rank the same. The name is
        // put both in the profile and at the top of the resume text, where parsers find it.
        for (Pair p : PAIRS) {
            FitResult first = null;
            for (String name : NAMES) {
                FitResult r = FitService.score(p.order(), new CandidateText(
                        UUID.randomUUID(), name, null, List.of(), name + "\n" + p.plain(), p.years()));
                if (first == null) {
                    first = r;
                    continue;
                }
                assertThat(r.score()).as(p.role() + " / " + name).isEqualTo(first.score());
                assertThat(r.confidence()).as(p.role() + " / " + name).isEqualTo(first.confidence());
                // Evidence quotes the text around a match, so it may include the name; which skills
                // matched must not change.
                assertThat(r.matched().stream().map(m -> m.skill() + ":" + m.matched()).toList())
                        .as(p.role() + " / " + name)
                        .isEqualTo(first.matched().stream().map(m -> m.skill() + ":" + m.matched()).toList());
                assertThat(r.missingRequired()).as(p.role() + " / " + name).isEqualTo(first.missingRequired());
            }
        }
    }
}
