package com.jobocate.candidate.application;

import com.jobocate.candidate.application.FitService.CandidateText;
import com.jobocate.candidate.application.FitService.Requirements;
import com.jobocate.candidate.infrastructure.events.AuditRecorder;
import java.sql.Array;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Ranking test on past placements (IATS-213). Replays past orders against the vault as it was at the
 * time and asks: where did the person the firm actually placed land, under the Fit Score and under a
 * plain keyword search? Read only; it changes nothing about anyone and decides nothing.
 *
 * <p>Two rules keep the test honest. Leakage: with {@code asOf}, only resumes received before that
 * moment count, and only their text. Ties: a placed person's rank is 1 + everyone else who scored the
 * same or better, so ties are always counted against us.
 */
@Service
public class RankingBacktestService {

    public static final int MAX_CASES = 200;
    public static final int MAX_PLACED = 20;
    public static final int DEFAULT_K = 10;
    static final int VAULT_LIMIT = 50_000;

    public static final String NOTE =
            "A test of the ranking against past placements, not advice about any person. "
                    + "Ties count against the Fit Score. Resumes received after a case's date, and today's profile headlines, are left out.";

    private final NamedParameterJdbcTemplate jdbc;

    private final AuditRecorder audit;

    public RankingBacktestService(NamedParameterJdbcTemplate jdbc, AuditRecorder audit) {
        this.jdbc = jdbc;
        this.audit = audit;
    }

    public record Case(String label, Requirements requirements, List<UUID> placedCandidateIds, OffsetDateTime asOf) {}

    public record Request(List<Case> cases, Integer k) {}

    /** Where one placed person landed. A null rank means the method did not return them at all. */
    public record PlacedRank(UUID candidateProfileId, boolean inVaultAtTime, Integer fitRank, Integer fitScore,
            Integer keywordRank) {}

    public record CaseResult(String label, int vaultSize, int keywordMatches, List<PlacedRank> placed,
            Integer bestFitRank, Integer bestKeywordRank, String winner) {}

    public record MethodSummary(int hitsAtK, double hitRateAtK, double mrr) {}

    public record Summary(int cases, int k, MethodSummary fit, MethodSummary keyword, int fitWins,
            int keywordWins, int ties, int casesWithNoPlacedInVault) {}

    public record Report(Summary summary, List<CaseResult> cases, String note) {}

    /** One person as the vault saw them at a given moment. */
    record Snapshot(CandidateText text, Instant receivedAt) {}

    // Not read-only: the audit record of the run is written in the same transaction.
    @Transactional
    public Report run(UUID tenantId, Request req) {
        if (req == null || req.cases() == null || req.cases().isEmpty()) {
            throw invalid("give at least one case");
        }
        if (req.cases().size() > MAX_CASES) throw invalid("at most " + MAX_CASES + " cases");
        int k = req.k() == null ? DEFAULT_K : req.k();
        if (k < 1 || k > 100) throw invalid("k must be between 1 and 100");

        List<CaseResult> results = new ArrayList<>();
        for (Case c : req.cases()) {
            if (c == null) throw invalid("a case is empty");
            List<UUID> placed = c.placedCandidateIds() == null ? List.of()
                    : new ArrayList<>(new LinkedHashSet<>(c.placedCandidateIds()));
            placed.removeIf(java.util.Objects::isNull);
            if (placed.isEmpty()) throw invalid("each case needs at least one placed person");
            if (placed.size() > MAX_PLACED) throw invalid("at most " + MAX_PLACED + " placed people per case");
            Requirements r = FitService.clean(c.requirements());
            results.add(evaluate(c.label(), r, placed, vault(tenantId, c.asOf())));
        }
        Summary summary = summarise(results, k);
        audit.record(tenantId, "ranking.backtest_run", "tenant", tenantId,
                Map.of("cases", summary.cases(), "k", k));
        return new Report(summary, results, NOTE);
    }

    static CaseResult evaluate(String label, Requirements r, List<UUID> placed, List<Snapshot> vault) {
        int n = vault.size();
        int[] scores = new int[n];
        boolean[] keyword = new boolean[n];
        Map<UUID, Integer> index = new HashMap<>();
        int keywordMatches = 0;
        for (int i = 0; i < n; i++) {
            CandidateText t = vault.get(i).text();
            index.put(t.id(), i);
            scores[i] = FitService.score(r, t).score();
            keyword[i] = keywordMatch(r, t);
            if (keyword[i]) keywordMatches++;
        }

        List<PlacedRank> ranks = new ArrayList<>();
        Integer bestFit = null, bestKeyword = null;
        for (UUID id : placed) {
            Integer i = index.get(id);
            if (i == null) {
                ranks.add(new PlacedRank(id, false, null, null, null));
                continue;
            }
            Integer fitRank = null;
            if (scores[i] > 0) {
                int ahead = 0;
                for (int j = 0; j < n; j++) if (j != i && scores[j] >= scores[i]) ahead++;
                fitRank = ahead + 1;
            }
            Integer kwRank = null;
            if (keyword[i]) {
                Instant mine = vault.get(i).receivedAt();
                int ahead = 0;
                for (int j = 0; j < n; j++) {
                    if (j != i && keyword[j] && !newer(mine, vault.get(j).receivedAt())) ahead++;
                }
                kwRank = ahead + 1;
            }
            ranks.add(new PlacedRank(id, true, fitRank, scores[i], kwRank));
            bestFit = min(bestFit, fitRank);
            bestKeyword = min(bestKeyword, kwRank);
        }
        return new CaseResult(label, n, keywordMatches, ranks, bestFit, bestKeyword, winner(bestFit, bestKeyword));
    }

    /**
     * The baseline a firm's own ATS gives: a boolean search for every must-have skill (any common
     * spelling, the same word rule as Fit), newest resume first. With no must-haves, any nice-to-have.
     */
    static boolean keywordMatch(Requirements r, CandidateText c) {
        String text = String.join("\n", c.text() == null ? "" : c.text(), c.headline() == null ? "" : c.headline());
        Set<String> listed = new LinkedHashSet<>();
        c.skills().forEach(s -> listed.add(s.toLowerCase(Locale.ROOT)));
        if (!r.required().isEmpty()) {
            return r.required().stream().allMatch(s -> FitService.match(s, true, listed, text).matched());
        }
        return r.niceToHave().stream().anyMatch(s -> FitService.match(s, false, listed, text).matched());
    }

    /** True when {@code mine} is strictly newer than {@code other}; equal or unknown counts against us. */
    private static boolean newer(Instant mine, Instant other) {
        if (mine == null) return false;
        if (other == null) return true;
        return mine.isAfter(other);
    }

    private static String winner(Integer fit, Integer keyword) {
        if (fit == null && keyword == null) return "NEITHER";
        if (keyword == null || (fit != null && fit < keyword)) return "FIT";
        if (fit == null || keyword < fit) return "KEYWORD";
        return "TIE";
    }

    static Summary summarise(List<CaseResult> results, int k) {
        int fitHits = 0, kwHits = 0, fitWins = 0, kwWins = 0, ties = 0, absent = 0;
        double fitRr = 0, kwRr = 0;
        for (CaseResult c : results) {
            if (c.bestFitRank() != null) {
                fitRr += 1.0 / c.bestFitRank();
                if (c.bestFitRank() <= k) fitHits++;
            }
            if (c.bestKeywordRank() != null) {
                kwRr += 1.0 / c.bestKeywordRank();
                if (c.bestKeywordRank() <= k) kwHits++;
            }
            switch (c.winner()) {
                case "FIT" -> fitWins++;
                case "KEYWORD" -> kwWins++;
                case "TIE" -> ties++;
                default -> { }
            }
            if (c.placed().stream().noneMatch(PlacedRank::inVaultAtTime)) absent++;
        }
        int n = results.size();
        return new Summary(n, k,
                new MethodSummary(fitHits, round(fitHits, n), round(fitRr, n)),
                new MethodSummary(kwHits, round(kwHits, n), round(kwRr, n)),
                fitWins, kwWins, ties, absent);
    }

    private static double round(double v, int n) {
        return n == 0 ? 0 : Math.round(1000.0 * v / n) / 1000.0;
    }

    private static Integer min(Integer a, Integer b) {
        if (a == null) return b;
        if (b == null) return a;
        return Math.min(a, b);
    }

    /** Every person in the firm's vault with their newest parsed resume received before {@code asOf}. */
    private List<Snapshot> vault(UUID tenantId, OffsetDateTime asOf) {
        MapSqlParameterSource p = new MapSqlParameterSource("t", tenantId).addValue("limit", VAULT_LIMIT);
        String before = "";
        // The profile headline is today's, and is often rewritten after a placement ("Java developer
        // at <the client>"), so a dated case leaves it out and scores from the resume of the time.
        String headline = "c.headline";
        if (asOf != null) {
            p.addValue("asOf", Timestamp.from(asOf.toInstant()));
            before = " AND r.received_at < :asOf";
            headline = "NULL::text AS headline";
        }
        String sql = """
                SELECT DISTINCT ON (c.id) c.id, c.full_name, %s, f.skills, f.parsed_text,
                       f.total_experience_years, r.received_at
                  FROM candidate_profiles c
                  JOIN resumes r ON r.candidate_profile_id = c.id AND r.tenant_id = c.tenant_id%s
                  LEFT JOIN resume_parsed_fields f ON f.resume_id = r.id
                 WHERE c.tenant_id = :t AND c.deleted_at IS NULL
                 ORDER BY c.id, (f.resume_id IS NULL), r.received_at DESC
                 LIMIT :limit
                """.formatted(headline, before);
        return jdbc.query(sql, p, RankingBacktestService::row);
    }

    private static Snapshot row(ResultSet rs, int i) throws SQLException {
        Array arr = rs.getArray("skills");
        List<String> skills = arr == null ? List.of() : Arrays.asList((String[]) arr.getArray());
        Timestamp received = rs.getTimestamp("received_at");
        return new Snapshot(
                new CandidateText(rs.getObject("id", UUID.class), rs.getString("full_name"), rs.getString("headline"),
                        skills, rs.getString("parsed_text"), rs.getBigDecimal("total_experience_years")),
                received == null ? null : received.toInstant());
    }

    private static PrivacyException invalid(String message) {
        return new PrivacyException(PrivacyException.Kind.VALIDATION_FAILED, message);
    }
}
