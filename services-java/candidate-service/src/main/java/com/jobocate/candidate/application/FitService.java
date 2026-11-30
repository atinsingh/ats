package com.jobocate.candidate.application;

import java.math.BigDecimal;
import java.sql.Array;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Fit Score for an order (IATS-206). Deterministic and explainable: every matched skill comes with
 * the text it was found in, every missing one is listed, and confidence says how much readable text
 * the score rests on. Advice for a recruiter only: the ranking never removes, hides or rejects anyone.
 */
@Service
public class FitService {

    public static final String NOTE =
            "A suggestion based on the resume text, not a decision. Missing skills may simply be unwritten; a person decides.";
    public static final int RANK_LIMIT = 50;
    static final int SCAN_LIMIT = 2000;
    static final int EXCERPT_RADIUS = 60;
    // Same floor as the parser's "no text" check: any real text counts, however short.
    static final int MIN_READABLE_CHARS = 40;

    /** Common spellings of the same skill. Matching any spelling counts. */
    static final Map<String, List<String>> ALIASES = Map.ofEntries(
            Map.entry("kubernetes", List.of("k8s")),
            Map.entry("javascript", List.of("js", "ecmascript")),
            Map.entry("typescript", List.of("ts")),
            Map.entry("postgresql", List.of("postgres", "psql")),
            Map.entry("go", List.of("golang")),
            Map.entry("node.js", List.of("node", "nodejs")),
            Map.entry("react", List.of("react.js", "reactjs")),
            Map.entry("amazon web services", List.of("aws")),
            Map.entry("google cloud", List.of("gcp")),
            Map.entry("c#", List.of("csharp", ".net")),
            Map.entry("machine learning", List.of("ml")));

    private final NamedParameterJdbcTemplate jdbc;
    private final TrustService trust;

    public FitService(NamedParameterJdbcTemplate jdbc, TrustService trust) {
        this.jdbc = jdbc;
        this.trust = trust;
    }

    public record Requirements(List<String> required, List<String> niceToHave, BigDecimal minYears) {}

    public record SkillMatch(String skill, boolean required, boolean matched, String evidence) {}

    public record FitResult(
            UUID candidateProfileId,
            String fullName,
            int score,
            String confidence,
            List<SkillMatch> matched,
            List<String> missingRequired,
            List<String> missingNiceToHave,
            String years,
            List<String> missingInformation,
            String trustLevel) {}

    public record Ranking(List<FitResult> results, int scanned, int notScoredUnreadable, String note) {}

    /** What the score reads for one person: their newest parsed resume plus the profile headline. */
    record CandidateText(UUID id, String fullName, String headline, List<String> skills, String text, BigDecimal years) {}

    @Transactional(readOnly = true)
    public FitResult fit(UUID tenantId, UUID candidateId, Requirements req) {
        Requirements r = clean(req);
        List<CandidateText> rows = load(tenantId, candidateId, List.of(), 1);
        if (rows.isEmpty()) {
            throw new PrivacyException(PrivacyException.Kind.CANDIDATE_NOT_FOUND, "candidate not found");
        }
        return withTrust(tenantId, score(r, rows.getFirst()));
    }

    @Transactional(readOnly = true)
    public Ranking rank(UUID tenantId, Requirements req) {
        Requirements r = clean(req);
        List<String> terms = new ArrayList<>();
        for (String s : concat(r.required(), r.niceToHave())) {
            terms.add(s);
            terms.addAll(ALIASES.getOrDefault(s, List.of()));
        }
        List<CandidateText> rows = load(tenantId, null, terms, SCAN_LIMIT);
        List<FitResult> scored = new ArrayList<>(rows.stream().map(c -> score(r, c)).toList());
        scored.sort(Comparator.comparingInt(FitResult::score).reversed().thenComparing(FitResult::fullName));
        List<FitResult> top = scored.stream().limit(RANK_LIMIT).map(f -> withTrust(tenantId, f)).toList();
        Integer unreadable = jdbc.queryForObject(
                """
                SELECT count(*) FROM candidate_profiles c
                 WHERE c.tenant_id = :t AND c.deleted_at IS NULL
                   AND NOT EXISTS (SELECT 1 FROM resumes r JOIN resume_parsed_fields f ON f.resume_id = r.id
                                    WHERE r.candidate_profile_id = c.id AND r.tenant_id = :t
                                      AND coalesce(f.parsed_text, '') <> '')
                """,
                new MapSqlParameterSource("t", tenantId),
                Integer.class);
        return new Ranking(top, rows.size(), unreadable == null ? 0 : unreadable, NOTE);
    }

    static FitResult score(Requirements r, CandidateText c) {
        String text = String.join("\n",
                c.text() == null ? "" : c.text(), c.headline() == null ? "" : c.headline());
        Set<String> listed = new LinkedHashSet<>();
        c.skills().forEach(s -> listed.add(s.toLowerCase(Locale.ROOT)));

        List<SkillMatch> matched = new ArrayList<>();
        List<String> missingRequired = new ArrayList<>();
        List<String> missingNice = new ArrayList<>();
        for (String skill : r.required()) {
            SkillMatch m = match(skill, true, listed, text);
            if (m.matched()) matched.add(m); else missingRequired.add(skill);
        }
        for (String skill : r.niceToHave()) {
            SkillMatch m = match(skill, false, listed, text);
            if (m.matched()) matched.add(m); else missingNice.add(skill);
        }

        String years;
        if (r.minYears() == null) years = "NOT_ASKED";
        else if (c.years() == null) years = "UNKNOWN";
        else years = c.years().compareTo(r.minYears()) >= 0 ? "MET" : "NOT_MET";

        double weight = 0, earned = 0;
        if (!r.required().isEmpty()) {
            weight += 0.7;
            earned += 0.7 * (r.required().size() - missingRequired.size()) / r.required().size();
        }
        if (!r.niceToHave().isEmpty()) {
            weight += 0.2;
            earned += 0.2 * (r.niceToHave().size() - missingNice.size()) / r.niceToHave().size();
        }
        if (!"NOT_ASKED".equals(years)) {
            weight += 0.1;
            earned += "MET".equals(years) ? 0.1 : 0;
        }
        int score = weight == 0 ? 0 : (int) Math.round(100 * earned / weight);

        List<String> missingInfo = new ArrayList<>();
        int chars = c.text() == null ? 0 : c.text().length();
        if (chars == 0) missingInfo.add("No readable resume; scored from the profile only.");
        if ("UNKNOWN".equals(years)) missingInfo.add("Years of experience not found in the resume.");
        // Confidence depends on what information exists, never on how long or polished the writing is
        // (see the fairness check, IATS-207).
        boolean readable = chars >= MIN_READABLE_CHARS;
        String confidence = !readable ? "LOW" : "UNKNOWN".equals(years) ? "MEDIUM" : "HIGH";

        return new FitResult(c.id(), c.fullName(), score, confidence, matched, missingRequired, missingNice, years,
                missingInfo, null);
    }

    static SkillMatch match(String skill, boolean required, Set<String> listed, String text) {
        List<String> spellings = concat(List.of(skill), ALIASES.getOrDefault(skill, List.of()));
        for (String s : spellings) {
            if (listed.contains(s)) {
                return new SkillMatch(skill, required, true, "Listed in parsed skills: " + s);
            }
        }
        for (String s : spellings) {
            Matcher m = Pattern.compile(
                            "(?<![\\p{Alnum}+#])" + Pattern.quote(s) + "(?![\\p{Alnum}+#])",
                            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE)
                    .matcher(text);
            if (m.find()) {
                int from = Math.max(0, m.start() - EXCERPT_RADIUS);
                int to = Math.min(text.length(), m.end() + EXCERPT_RADIUS);
                String excerpt = (from > 0 ? "…" : "") + text.substring(from, to).replaceAll("\\s+", " ").trim()
                        + (to < text.length() ? "…" : "");
                return new SkillMatch(skill, required, true, excerpt);
            }
        }
        return new SkillMatch(skill, required, false, null);
    }

    private FitResult withTrust(UUID tenantId, FitResult f) {
        String level = trust.report(tenantId, f.candidateProfileId()).level();
        return new FitResult(f.candidateProfileId(), f.fullName(), f.score(), f.confidence(), f.matched(),
                f.missingRequired(), f.missingNiceToHave(), f.years(), f.missingInformation(), level);
    }

    private List<CandidateText> load(UUID tenantId, UUID candidateId, List<String> anyOf, int limit) {
        MapSqlParameterSource p = new MapSqlParameterSource("t", tenantId).addValue("limit", limit);
        StringBuilder where = new StringBuilder();
        if (candidateId != null) {
            p.addValue("c", candidateId);
            where.append(" AND c.id = :c");
        }
        List<String> likes = new ArrayList<>();
        for (int i = 0; i < anyOf.size(); i++) {
            // Same word rule as the scoring, so short skills like "go" don't pull in every "good".
            p.addValue("p" + i, "(^|[^a-z0-9+#])" + anyOf.get(i).replaceAll("([\\W])", "\\\\$1") + "($|[^a-z0-9+#])");
            likes.add("x.haystack ~ :p" + i);
        }
        String filter = likes.isEmpty() ? "" : " WHERE " + String.join(" OR ", likes);
        String sql = """
                SELECT * FROM (
                  SELECT DISTINCT ON (c.id) c.id, c.full_name, c.headline, f.skills, f.parsed_text,
                         f.total_experience_years,
                         lower(coalesce(f.parsed_text, '') || ' ' || array_to_string(coalesce(f.skills, ARRAY[]::text[]), ' ')
                               || ' ' || coalesce(c.headline, '')) AS haystack
                    FROM candidate_profiles c
                    LEFT JOIN resumes r ON r.candidate_profile_id = c.id AND r.tenant_id = c.tenant_id
                    LEFT JOIN resume_parsed_fields f ON f.resume_id = r.id
                   WHERE c.tenant_id = :t AND c.deleted_at IS NULL%s
                   ORDER BY c.id, f.parsed_at DESC NULLS LAST, r.received_at DESC NULLS LAST
                ) x%s
                LIMIT :limit
                """.formatted(where, filter);
        return jdbc.query(sql, p, FitService::row);
    }

    private static CandidateText row(ResultSet rs, int i) throws SQLException {
        Array arr = rs.getArray("skills");
        List<String> skills = arr == null ? List.of() : Arrays.asList((String[]) arr.getArray());
        return new CandidateText(
                rs.getObject("id", UUID.class),
                rs.getString("full_name"),
                rs.getString("headline"),
                skills,
                rs.getString("parsed_text"),
                rs.getBigDecimal("total_experience_years"));
    }

    private static Requirements clean(Requirements req) {
        if (req == null) {
            throw new PrivacyException(PrivacyException.Kind.VALIDATION_FAILED, "requirements are required");
        }
        List<String> required = norm(req.required());
        List<String> nice = norm(req.niceToHave());
        nice.removeAll(required);
        if (required.isEmpty() && nice.isEmpty()) {
            throw new PrivacyException(PrivacyException.Kind.VALIDATION_FAILED, "give at least one skill");
        }
        if (required.size() + nice.size() > 40) {
            throw new PrivacyException(PrivacyException.Kind.VALIDATION_FAILED, "at most 40 skills");
        }
        return new Requirements(required, nice, req.minYears());
    }

    private static List<String> norm(List<String> in) {
        if (in == null) return new ArrayList<>();
        LinkedHashSet<String> out = new LinkedHashSet<>();
        for (String s : in) {
            if (s != null && !s.isBlank() && s.length() <= 64) out.add(s.trim().toLowerCase(Locale.ROOT));
        }
        return new ArrayList<>(out);
    }

    private static List<String> concat(List<String> a, List<String> b) {
        List<String> out = new ArrayList<>(a);
        out.addAll(b);
        return out;
    }
}
