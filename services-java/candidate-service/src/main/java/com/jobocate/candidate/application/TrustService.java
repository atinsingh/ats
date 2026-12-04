package com.jobocate.candidate.application;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Trust Score for one candidate (IATS-205): checks across the firm's own database plus the resume
 * text signals from the parser (IATS-204). Every signal carries its reason and evidence. The level
 * is advice for a person; nothing is rejected, hidden or ranked down on it.
 */
@Service
public class TrustService {

    public static final String DISCLAIMER =
            "These are reasons to look closer, not a verdict. A person decides; nothing is rejected automatically.";
    static final int BURST_JOBS = 10;

    private static final Map<String, Integer> ORDER = Map.of("high", 0, "medium", 1, "low", 2, "info", 3);

    private final NamedParameterJdbcTemplate jdbc;
    private final TextSketchIndex sketches;

    public TrustService(NamedParameterJdbcTemplate jdbc, TextSketchIndex sketches) {
        this.jdbc = jdbc;
        this.sketches = sketches;
    }

    public record Signal(
            String code,
            String severity,
            String reason,
            String source,
            UUID resumeId,
            List<Integer> lines,
            String excerpt,
            List<UUID> relatedCandidateIds) {}

    public record TrustReport(UUID candidateProfileId, String level, List<Signal> signals, String note) {}

    @Transactional(readOnly = true)
    public TrustReport report(UUID tenantId, UUID candidateId) {
        MapSqlParameterSource p = new MapSqlParameterSource("t", tenantId).addValue("c", candidateId);
        Integer found = jdbc.queryForObject(
                "SELECT count(*) FROM candidate_profiles WHERE id = :c AND tenant_id = :t AND deleted_at IS NULL", p, Integer.class);
        if (found == null || found == 0) {
            throw new PrivacyException(PrivacyException.Kind.CANDIDATE_NOT_FOUND, "candidate not found");
        }
        List<Signal> signals = new ArrayList<>();
        List<Signal> file = sharedFile(p);
        signals.addAll(file);
        signals.addAll(similarText(tenantId, candidateId, file));
        signals.addAll(sharedPhone(p));
        signals.addAll(otherNameOnEmail(p));
        signals.addAll(resumeEmailOfSomeoneElse(p));
        signals.addAll(burst(p));
        signals.addAll(changedWorkHistory(p));
        signals.addAll(textSignals(p));
        signals.sort(Comparator.comparingInt((Signal s) -> ORDER.getOrDefault(s.severity(), 9)));
        return new TrustReport(candidateId, level(signals), signals, DISCLAIMER);
    }

    static String level(List<Signal> signals) {
        long high = signals.stream().filter(s -> "high".equals(s.severity())).count();
        long medium = signals.stream().filter(s -> "medium".equals(s.severity())).count();
        long low = signals.stream().filter(s -> "low".equals(s.severity())).count();
        if (high > 0) return "HIGH";
        if (medium > 0 || low >= 3) return "MEDIUM";
        if (low > 0) return "LOW";
        return "NONE_FOUND";
    }

    private List<Signal> sharedFile(MapSqlParameterSource p) {
        List<UUID> others = jdbc.queryForList(
                """
                SELECT DISTINCT o.candidate_profile_id FROM resumes mine
                  JOIN resumes o ON o.tenant_id = mine.tenant_id AND o.content_sha256 = mine.content_sha256
                                AND o.candidate_profile_id <> mine.candidate_profile_id
                 WHERE mine.tenant_id = :t AND mine.candidate_profile_id = :c AND mine.content_sha256 IS NOT NULL
                """,
                p, UUID.class);
        return others.isEmpty() ? List.of() : List.of(database(
                "SHARED_RESUME_FILE", "high",
                "The exact same resume file is also kept under " + people(others.size()) + " in your database.",
                others));
    }

    /** IATS-223: mostly the same resume text under other people, even when the file differs. */
    private List<Signal> similarText(UUID tenantId, UUID candidateId, List<Signal> sameFile) {
        List<UUID> others = new ArrayList<>(sketches.similarPeople(tenantId, candidateId));
        // People already named by the exact-file check are not repeated.
        sameFile.forEach(s -> others.removeAll(s.relatedCandidateIds()));
        return others.isEmpty() ? List.of() : List.of(database(
                "SIMILAR_RESUME_TEXT", "medium",
                "Most of this resume's wording also appears in the resume of " + people(others.size())
                        + " in your database. It can be a shared template or a reused resume; compare them.",
                others));
    }

    /** IATS-224: a submission used this person's email under a clearly different name. */
    private List<Signal> otherNameOnEmail(MapSqlParameterSource p) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                """
                SELECT DISTINCT r.submitted_name, c.full_name FROM resumes r
                  JOIN candidate_profiles c ON c.id = r.candidate_profile_id AND c.tenant_id = r.tenant_id
                 WHERE r.tenant_id = :t AND r.candidate_profile_id = :c AND r.submitted_name IS NOT NULL
                """,
                p);
        List<String> different = rows.stream()
                .filter(r -> !sameName((String) r.get("submitted_name"), (String) r.get("full_name")))
                .map(r -> (String) r.get("submitted_name"))
                .toList();
        if (different.isEmpty()) return List.of();
        return List.of(new Signal("OTHER_NAME_ON_EMAIL", "medium",
                "Someone applied with this person's email under a different name: " + String.join(", ", different)
                        + ". It may be a nickname or a typo, or someone else using this email.",
                "DATABASE", null, List.of(), null, List.of()));
    }

    /**
     * Same person's name, loosely: letters only, any case or order, and a middle name or initial
     * may be added or left out ("Sam Lee" = "lee, sam" = "Sam J. Lee").
     */
    static boolean sameName(String a, String b) {
        java.util.Set<String> x = nameParts(a), y = nameParts(b);
        if (x.isEmpty() || y.isEmpty()) return true;
        java.util.Set<String> xs = new java.util.HashSet<>(x), ys = new java.util.HashSet<>(y);
        xs.removeIf(t -> t.length() == 1);
        ys.removeIf(t -> t.length() == 1);
        return x.containsAll(ys) || y.containsAll(xs);
    }

    private static java.util.Set<String> nameParts(String n) {
        java.util.Set<String> out = new java.util.HashSet<>();
        if (n == null) return out;
        for (String t : java.text.Normalizer.normalize(n.toLowerCase(java.util.Locale.ROOT), java.text.Normalizer.Form.NFD)
                .replaceAll("\\p{M}", "").split("[^\\p{L}]+")) {
            if (!t.isEmpty()) out.add(t);
        }
        return out;
    }

    private List<Signal> sharedPhone(MapSqlParameterSource p) {
        List<UUID> others = jdbc.queryForList(
                """
                SELECT o.id FROM candidate_profiles me
                  JOIN candidate_profiles o ON o.tenant_id = me.tenant_id AND o.id <> me.id AND o.deleted_at IS NULL
                   AND right(regexp_replace(o.phone, '\\D', '', 'g'), 10) = right(regexp_replace(me.phone, '\\D', '', 'g'), 10)
                   AND lower(o.full_name) <> lower(me.full_name)
                 WHERE me.id = :c AND me.tenant_id = :t AND length(regexp_replace(coalesce(me.phone, ''), '\\D', '', 'g')) >= 7
                """,
                p, UUID.class);
        return others.isEmpty() ? List.of() : List.of(database(
                "SHARED_PHONE", "medium",
                "The same phone number is used by " + people(others.size()) + " with a different name.",
                others));
    }

    private List<Signal> resumeEmailOfSomeoneElse(MapSqlParameterSource p) {
        List<UUID> others = jdbc.queryForList(
                """
                SELECT DISTINCT o.id FROM resumes r
                  JOIN resume_parsed_fields f ON f.resume_id = r.id
                  JOIN candidate_profiles o ON o.tenant_id = r.tenant_id AND o.id <> r.candidate_profile_id
                   AND o.deleted_at IS NULL AND lower(o.email) = lower(f.email)
                 WHERE r.tenant_id = :t AND r.candidate_profile_id = :c AND f.email IS NOT NULL
                """,
                p, UUID.class);
        return others.isEmpty() ? List.of() : List.of(database(
                "RESUME_EMAIL_BELONGS_TO_OTHER", "medium",
                "The email written in the resume belongs to " + people(others.size()) + " in your database.",
                others));
    }

    private List<Signal> burst(MapSqlParameterSource p) {
        Integer jobs = jdbc.queryForObject(
                """
                SELECT coalesce(max(n), 0) FROM (
                  SELECT count(DISTINCT b.job_id) AS n FROM resumes a
                    JOIN resumes b ON b.tenant_id = a.tenant_id AND b.candidate_profile_id = a.candidate_profile_id
                     AND b.job_id IS NOT NULL AND b.received_at BETWEEN a.received_at AND a.received_at + interval '24 hours'
                   WHERE a.tenant_id = :t AND a.candidate_profile_id = :c
                   GROUP BY a.id) w
                """,
                p, Integer.class);
        return jobs != null && jobs >= BURST_JOBS ? List.of(database(
                "APPLICATION_BURST", "low",
                "Applied to " + jobs + " different jobs within 24 hours.", List.of())) : List.of();
    }

    static final int DATE_SHIFT_MONTHS = 6;

    /** One dated job from one resume, as the parser listed it (IATS-230). */
    record Job(UUID resumeId, java.time.Instant receivedAt, String key, String employer, Integer start, Integer end) {}

    /**
     * IATS-230: the same person's resumes give different dates for the same employer. People do
     * tidy their resumes, so it is a reason to ask, at medium, and only for a shift of 6+ months.
     */
    private List<Signal> changedWorkHistory(MapSqlParameterSource p) {
        List<Job> jobs = jdbc.query(
                """
                SELECT r.id AS resume_id, r.received_at, j->>'key' AS key, j->>'employer' AS employer,
                       j->>'start' AS start, j->>'end' AS "end"
                  FROM resumes r
                  JOIN resume_parsed_fields f ON f.resume_id = r.id
                 CROSS JOIN LATERAL jsonb_array_elements(
                       CASE WHEN jsonb_typeof(f.structured->'work_history') = 'array'
                            THEN f.structured->'work_history' ELSE '[]'::jsonb END) j
                 WHERE r.tenant_id = :t AND r.candidate_profile_id = :c
                """,
                p,
                (rs, i) -> new Job(
                        rs.getObject("resume_id", UUID.class),
                        rs.getTimestamp("received_at") == null ? null : rs.getTimestamp("received_at").toInstant(),
                        rs.getString("key"),
                        rs.getString("employer"),
                        month(rs.getString("start")),
                        month(rs.getString("end"))));
        return changedWorkHistory(jobs);
    }

    static List<Signal> changedWorkHistory(List<Job> jobs) {
        Map<String, List<Job>> byEmployer = new java.util.TreeMap<>();
        for (Job j : jobs) {
            if (j.key() != null && !j.key().isBlank() && j.start() != null) {
                byEmployer.computeIfAbsent(j.key(), k -> new ArrayList<>()).add(j);
            }
        }
        List<Signal> out = new ArrayList<>();
        for (List<Job> same : byEmployer.values()) {
            Job first = null, second = null;
            outer:
            for (int a = 0; a < same.size(); a++) {
                for (int b = a + 1; b < same.size(); b++) {
                    Job x = same.get(a), y = same.get(b);
                    if (x.resumeId().equals(y.resumeId())) continue;
                    boolean startMoved = Math.abs(x.start() - y.start()) >= DATE_SHIFT_MONTHS;
                    boolean endMoved = x.end() != null && y.end() != null && Math.abs(x.end() - y.end()) >= DATE_SHIFT_MONTHS;
                    if (startMoved || endMoved) {
                        first = x;
                        second = y;
                        break outer;
                    }
                }
            }
            if (first != null) {
                out.add(new Signal("CHANGED_WORK_HISTORY", "medium",
                        "Two resumes from this person give different dates for " + first.employer() + ": "
                                + span(first) + " and " + span(second) + ". People do tidy resumes; worth asking.",
                        "DATABASE", null, List.of(), null, List.of()));
            }
        }
        return out;
    }

    private static Integer month(String yyyyMm) {
        if (yyyyMm == null || !yyyyMm.matches("\\d{4}-\\d{2}")) return null;
        return Integer.parseInt(yyyyMm.substring(0, 4)) * 12 + Integer.parseInt(yyyyMm.substring(5)) - 1;
    }

    private static String span(Job j) {
        return ym(j.start()) + " to " + (j.end() == null ? "now" : ym(j.end()));
    }

    private static String ym(int m) {
        return java.time.Month.of(m % 12 + 1).getDisplayName(java.time.format.TextStyle.SHORT, java.util.Locale.ENGLISH)
                + " " + (m / 12);
    }

    private List<Signal> textSignals(MapSqlParameterSource p) {
        return jdbc.query(
                """
                SELECT r.id AS resume_id, s->>'code' AS code, s->>'severity' AS severity, s->>'reason' AS reason,
                       s->>'excerpt' AS excerpt, (s->'lines')::text AS lines
                  FROM resumes r
                  JOIN resume_parsed_fields f ON f.resume_id = r.id
                 CROSS JOIN LATERAL jsonb_array_elements(
                       CASE WHEN jsonb_typeof(f.structured->'trust_signals') = 'array'
                            THEN f.structured->'trust_signals' ELSE '[]'::jsonb END) s
                 WHERE r.tenant_id = :t AND r.candidate_profile_id = :c
                """,
                p,
                (rs, i) -> new Signal(
                        rs.getString("code"),
                        ORDER.containsKey(rs.getString("severity")) ? rs.getString("severity") : "info",
                        rs.getString("reason"),
                        "RESUME_TEXT",
                        rs.getObject("resume_id", UUID.class),
                        lines(rs.getString("lines")),
                        rs.getString("excerpt"),
                        List.of()));
    }

    private static Signal database(String code, String severity, String reason, List<UUID> others) {
        return new Signal(code, severity, reason, "DATABASE", null, List.of(), null, others);
    }

    private static String people(int n) {
        return n == 1 ? "1 other person" : n + " other people";
    }

    static List<Integer> lines(String json) {
        if (json == null) return List.of();
        String inner = json.replaceAll("[\\[\\]\\s]", "");
        if (inner.isEmpty()) return List.of();
        return Arrays.stream(inner.split(",")).filter(x -> x.matches("\\d{1,6}")).map(Integer::valueOf).toList();
    }
}
