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
    static final int EXCERPT_RADIUS = 60;
    // Same floor as the parser's "no text" check: any real text counts, however short.
    static final int MIN_READABLE_CHARS = 40;

    /** Common spellings of the same skill. Matching any spelling counts. */
    static final Map<String, List<String>> ALIASES = Map.ofEntries(
            Map.entry("kubernetes", List.of("k8s")),
            Map.entry("javascript", List.of("js", "ecmascript")),
            Map.entry("typescript", List.of()),
            Map.entry("postgresql", List.of("postgres", "psql")),
            Map.entry("go", List.of("golang")),
            Map.entry("node.js", List.of("node", "nodejs")),
            Map.entry("react", List.of("react.js", "reactjs")),
            Map.entry("amazon web services", List.of("aws")),
            Map.entry("google cloud", List.of("gcp")),
            Map.entry("c#", List.of("csharp")),
            Map.entry("machine learning", List.of("ml")));

    /**
     * Skills that are also everyday words ("I will go", "Rest of the team"). In free text they count
     * only in this exact capitalisation; a parsed skills list still counts in any case.
     */
    static final Map<String, String> CASE_SENSITIVE_IN_TEXT = Map.of("go", "Go", "rest", "REST", "r", "R", "c", "C");

    /** Every spelling of a skill, whichever spelling the order used: "aws" also finds "Amazon Web Services". */
    static List<String> spellings(String skill) {
        LinkedHashSet<String> out = new LinkedHashSet<>();
        out.add(skill);
        for (Map.Entry<String, List<String>> e : ALIASES.entrySet()) {
            if (e.getKey().equals(skill) || e.getValue().contains(skill)) {
                out.add(e.getKey());
                out.addAll(e.getValue());
            }
        }
        return new ArrayList<>(out);
    }

    private final NamedParameterJdbcTemplate jdbc;
    private final TrustService trust;
    private final CandidateSearchIndex index;

    public FitService(NamedParameterJdbcTemplate jdbc, TrustService trust, CandidateSearchIndex index) {
        this.jdbc = jdbc;
        this.trust = trust;
        this.index = index;
    }

    /** {@code exclude}: a ranking leaves out anyone who shows one of these. Scoring named people ignores it. */
    public record Requirements(List<String> required, List<String> niceToHave, BigDecimal minYears, List<String> exclude) {
        public Requirements(List<String> required, List<String> niceToHave, BigDecimal minYears) {
            this(required, niceToHave, minYears, List.of());
        }
    }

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

    /** {@code scanned}: everyone in the firm the search covered. */
    public record Ranking(List<FitResult> results, int scanned, int notScoredUnreadable, String note) {}

    /** What the score reads for one person: their newest parsed resume plus the profile headline. */
    record CandidateText(UUID id, String fullName, String headline, List<String> skills, String text, BigDecimal years) {}

    /**
     * Ranking order: more must-haves met first (a must-have is a must-have), then the score. Ties
     * fall back to the candidate id, which carries no meaning; never the name, which is a proxy for
     * origin and would decide who makes the top 50.
     */
    static final Comparator<FitResult> ORDER = Comparator
            .comparingInt((FitResult f) -> f.missingRequired().size())
            .thenComparing(Comparator.comparingInt(FitResult::score).reversed())
            .thenComparing(FitResult::candidateProfileId);

    @Transactional(readOnly = true)
    public FitResult fit(UUID tenantId, UUID candidateId, Requirements req) {
        Requirements r = clean(req);
        List<CandidateText> rows = loadMany(tenantId, List.of(candidateId));
        if (rows.isEmpty()) {
            throw new PrivacyException(PrivacyException.Kind.CANDIDATE_NOT_FOUND, "candidate not found");
        }
        return withTrust(tenantId, withQuotes(score(r, rows.getFirst()), rows.getFirst()));
    }

    /** Most people one batch scores: a big job's applicants, not the whole vault. */
    public static final int BATCH_LIMIT = 500;

    public static final String NOT_MEASURED = "Fit not measured: the job lists no skills.";

    public record BatchRequest(List<UUID> candidateIds, Requirements requirements) {}

    /**
     * Fit and Trust for named people, for example a job's applicants (IATS-221). Ids outside the
     * caller's firm or erased are left out, so the answer never confirms they exist. Order follows
     * the request; nothing is sorted, hidden or rejected.
     */
    @Transactional(readOnly = true)
    public List<FitResult> fitMany(UUID tenantId, BatchRequest body) {
        if (body == null || body.candidateIds() == null || body.candidateIds().isEmpty()) {
            throw new PrivacyException(PrivacyException.Kind.VALIDATION_FAILED, "candidateIds are required");
        }
        List<UUID> ids = new ArrayList<>(new LinkedHashSet<>(body.candidateIds()));
        ids.removeIf(java.util.Objects::isNull);
        if (ids.size() > BATCH_LIMIT) {
            throw new PrivacyException(PrivacyException.Kind.VALIDATION_FAILED, "at most " + BATCH_LIMIT + " candidates");
        }
        // A job with no skills still gets names and Trust; Fit is then not measured (score 0, LOW,
        // and the reason in missingInformation), and the screen shows no Fit for it.
        Requirements r = body.requirements() == null ? null : clean(body.requirements());
        Map<UUID, CandidateText> byId = new java.util.HashMap<>();
        for (CandidateText c : loadMany(tenantId, ids)) byId.put(c.id(), c);
        List<FitResult> out = new ArrayList<>();
        for (UUID id : ids) {
            CandidateText c = byId.get(id);
            if (c == null) continue;
            FitResult f = r != null ? withQuotes(score(r, c), c)
                    : new FitResult(c.id(), c.fullName(), 0, "LOW", List.of(), List.of(), List.of(), "NOT_ASKED",
                            List.of(NOT_MEASURED), null);
            out.add(withTrust(tenantId, f));
        }
        return out;
    }

    private List<CandidateText> loadMany(UUID tenantId, List<UUID> ids) {
        MapSqlParameterSource p = new MapSqlParameterSource("t", tenantId).addValue("ids", ids);
        String sql = """
                SELECT DISTINCT ON (c.id) c.id, c.full_name, c.headline, f.skills, f.parsed_text,
                       f.total_experience_years
                  FROM candidate_profiles c
                  LEFT JOIN resumes r ON r.candidate_profile_id = c.id AND r.tenant_id = c.tenant_id
                  LEFT JOIN resume_parsed_fields f ON f.resume_id = r.id
                 WHERE c.tenant_id = :t AND c.deleted_at IS NULL AND c.id IN (:ids)
                 ORDER BY c.id, f.parsed_at DESC NULLS LAST, r.received_at DESC NULLS LAST
                """;
        return jdbc.query(sql, p, FitService::row);
    }

    @Transactional(readOnly = true)
    public Ranking rank(UUID tenantId, Requirements req) {
        Requirements r = clean(req);
        List<String> must = r.required().stream().map(x -> CandidateSearchIndex.anySkill(List.of(x))).toList();
        List<String> nice = r.niceToHave().stream().map(x -> CandidateSearchIndex.anySkill(List.of(x))).toList();
        List<String> best = new ArrayList<>(must.isEmpty() ? List.of() : nice);
        if (r.minYears() != null && r.minYears().signum() > 0) best.add(CandidateSearchIndex.atLeastYears(r.minYears().intValue()));
        List<String> wishes = must.isEmpty() ? nice : must;
        String without = r.exclude().isEmpty() ? null : CandidateSearchIndex.anySkill(r.exclude());
        List<UUID> found = new ArrayList<>(index.find(tenantId, wishes, best, null, without));
        // Someone who only shows a nice-to-have is still listed, after everyone with a must-have.
        if (!must.isEmpty() && !nice.isEmpty() && found.size() < CandidateSearchIndex.POOL) {
            for (UUID id : index.find(tenantId, nice, List.of(), null, without)) if (!found.contains(id)) found.add(id);
        }
        List<CandidateText> rows = found.isEmpty() ? List.of() : loadMany(tenantId, found);
        List<FitResult> scored = new ArrayList<>(
                rows.stream().map(c -> score(r, c)).filter(f -> !f.matched().isEmpty()).toList());
        scored.sort(ORDER);
        // Only the people shown are quoted: reading every scanned resume again would slow a big database.
        Map<UUID, CandidateText> byId = new java.util.HashMap<>();
        for (CandidateText c : rows) byId.put(c.id(), c);
        List<FitResult> top = scored.stream().limit(RANK_LIMIT)
                .map(f -> withTrust(tenantId, withQuotes(f, byId.get(f.candidateProfileId())))).toList();
        CandidateSearchIndex.Counts counts = index.counts(tenantId);
        return new Ranking(top, counts.people(), counts.unreadable(), NOTE);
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
        // Unknown years are left out of the score (shown as missing information), not counted as a no.
        if ("MET".equals(years) || "NOT_MET".equals(years)) {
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
        List<String> spellings = spellings(skill);
        for (String s : spellings) {
            if (listed.contains(s)) {
                return new SkillMatch(skill, required, true, "Listed in parsed skills: " + s);
            }
        }
        for (String s : spellings) {
            Matcher m = wordPattern(s).matcher(text);
            if (m.find()) return new SkillMatch(skill, required, true, excerpt(text, m));
        }
        return new SkillMatch(skill, required, false, null);
    }

    private static Pattern wordPattern(String spelling) {
        String exact = CASE_SENSITIVE_IN_TEXT.get(spelling);
        return Pattern.compile(
                "(?<![\\p{Alnum}+#])" + Pattern.quote(exact != null ? exact : spelling) + "(?![\\p{Alnum}+#])",
                exact != null ? 0 : Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    }

    private static String excerpt(String text, Matcher m) {
        int from = Math.max(0, m.start() - EXCERPT_RADIUS);
        int to = Math.min(text.length(), m.end() + EXCERPT_RADIUS);
        return (from > 0 ? "…" : "") + text.substring(from, to).replaceAll("\\s+", " ").trim()
                + (to < text.length() ? "…" : "");
    }

    /** Longest resume line quoted whole; a longer one is cut around the skill. */
    static final int MAX_QUOTE = 200;

    /**
     * Replaces each match's evidence with the resume line that shows it, when there is one. Changes
     * what is quoted, never what matched or the score.
     */
    static FitResult withQuotes(FitResult f, CandidateText c) {
        if (c.text() == null) return f;
        List<SkillMatch> quoted = f.matched().stream()
                .map(m -> {
                    String line = quote(m.skill(), c.text());
                    return line == null ? m : new SkillMatch(m.skill(), m.required(), m.matched(), line);
                })
                .toList();
        return new FitResult(f.candidateProfileId(), f.fullName(), f.score(), f.confidence(), quoted,
                f.missingRequired(), f.missingNiceToHave(), f.years(), f.missingInformation(), f.trustLevel());
    }

    /** The line that mentions the skill. A bullet, which says what they did, beats a list of skills. */
    static String quote(String skill, String text) {
        String first = null;
        for (String s : spellings(skill)) {
            Matcher m = wordPattern(s).matcher(text);
            while (m.find()) {
                int from = text.lastIndexOf('\n', m.start()) + 1;
                int end = text.indexOf('\n', m.end());
                int to = end < 0 ? text.length() : end;
                String line = to - from > MAX_QUOTE ? excerpt(text, m) : text.substring(from, to).trim();
                if (line.matches("[-*•–].*")) return line;
                if (first == null) first = line;
            }
        }
        return first;
    }

    private FitResult withTrust(UUID tenantId, FitResult f) {
        String level = trust.report(tenantId, f.candidateProfileId()).level();
        return new FitResult(f.candidateProfileId(), f.fullName(), f.score(), f.confidence(), f.matched(),
                f.missingRequired(), f.missingNiceToHave(), f.years(), f.missingInformation(), level);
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

    static Requirements clean(Requirements req) {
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
        return new Requirements(required, nice, req.minYears(), norm(req.exclude()));
    }

    private static List<String> norm(List<String> in) {
        if (in == null) return new ArrayList<>();
        LinkedHashSet<String> out = new LinkedHashSet<>();
        for (String s : in) {
            if (s != null && !s.isBlank() && s.length() <= 64) out.add(s.trim().toLowerCase(Locale.ROOT));
        }
        return new ArrayList<>(out);
    }

}
