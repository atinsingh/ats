package com.jobocate.candidate.application;

import com.jobocate.platform.tenant.TenantContext;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Searches the firm's own candidates for a job's must-haves. Tenant-scoped from trusted auth;
 * deleted profiles are never considered. A firm may search every resume it holds (FR-10.2);
 * {@code consent_searchable} governs search by other firms.
 *
 * <p>Each title list and each skill group counts as one must-have: it is found when any of its
 * terms appears, as a whole word, in the person's headline, desired role, summary, work history,
 * resume text or parsed skills. An exclude term in the headline or desired role leaves them out. This ranks; it
 * never contacts or decides about anyone.
 */
@Service
public class TalentSearchService {

    public static final int MAX_LIMIT = 50;

    private final NamedParameterJdbcTemplate jdbc;
    private final CandidateSearchIndex index;

    public TalentSearchService(NamedParameterJdbcTemplate jdbc, CandidateSearchIndex index) {
        this.jdbc = jdbc;
        this.index = index;
    }

    /** Places (city, province or country) and years each count as one more must-have. */
    public record Query(
            List<String> titles,
            List<List<String>> skills,
            List<String> exclude,
            Integer limit,
            List<String> places,
            Integer minYears) {}

    public record Match(
            String id,
            String fullName,
            String headline,
            String locationCity,
            String locationRegion,
            String availability,
            int found,
            int of,
            /** For each must-have found, the spelling that was found. */
            List<String> matched,
            /** Must-haves not mentioned; that may only mean nobody wrote them down. */
            List<String> missing,
            Instant updatedAt) {}

    private record Row(
            String id,
            String fullName,
            String headline,
            String city,
            String region,
            String country,
            java.math.BigDecimal years,
            String availability,
            Instant updatedAt,
            String role,
            Set<String> skills,
            String text) {}

    private static final String SQL =
            """
            SELECT c.id, c.full_name, c.headline, c.location_city, c.location_region, c.location_country,
                   c.availability, c.updated_at, concat_ws(' ', c.headline, c.desired_role) AS role,
                   w.skills AS work_skills, f.skills AS resume_skills, f.years,
                   concat_ws(E'\\n', c.headline, c.desired_role, c.summary, w.titles, f.parsed_text) AS body
              FROM candidate_profiles c
              LEFT JOIN LATERAL (
                SELECT string_agg(x.title, E'\\n') AS titles,
                       string_agg(array_to_string(x.skills, E'\\n'), E'\\n') AS skills
                  FROM candidate_work_experiences x WHERE x.candidate_profile_id = c.id) w ON true
              LEFT JOIN LATERAL (
                SELECT array_to_string(p.skills, E'\\n') AS skills, p.parsed_text, p.total_experience_years AS years
                  FROM resumes r JOIN resume_parsed_fields p ON p.resume_id = r.id
                 WHERE r.candidate_profile_id = c.id AND r.tenant_id = c.tenant_id
                 ORDER BY p.parsed_at DESC NULLS LAST, r.received_at DESC NULLS LAST LIMIT 1) f ON true
             WHERE c.tenant_id = :tenant AND c.deleted_at IS NULL AND c.id IN (:ids)
            """;

    private static Set<String> lines(String... lists) {
        Set<String> out = new HashSet<>();
        for (String l : lists) if (l != null) out.addAll(List.of(l.toLowerCase(Locale.ROOT).split("\n")));
        return out;
    }

    private static List<String> clean(List<String> terms) {
        if (terms == null) return List.of();
        return terms.stream()
                .filter(t -> t != null && !t.isBlank())
                .map(t -> t.trim().toLowerCase(Locale.ROOT))
                .distinct()
                .toList();
    }

    /** Same whole-word rule and spellings as the Fit score: "java" never finds "javascript". */
    private static boolean has(String term, Set<String> skills, String text) {
        return FitService.match(term, true, skills, text == null ? "" : text).matched();
    }

    private static boolean livesIn(String place, Row r) {
        String p = CandidateSearchIndex.words(place);
        return java.util.stream.Stream.of(r.city(), r.region(), r.country())
                .anyMatch(x -> CandidateSearchIndex.words(x).equals(p));
    }

    @Transactional(readOnly = true)
    public List<Match> search(Query q) {
        UUID tenant = TenantContext.requireTenant();
        List<String> titles = clean(q.titles());
        List<List<String>> groups =
                (q.skills() == null ? List.<List<String>>of() : q.skills())
                        .stream()
                        .map(TalentSearchService::clean)
                        .filter(g -> !g.isEmpty())
                        .toList();
        List<String> exclude = clean(q.exclude());
        List<String> places = clean(q.places());
        int minYears = q.minYears() == null ? 0 : Math.max(0, Math.min(q.minYears(), 60));
        int of = (titles.isEmpty() ? 0 : 1) + groups.size() + (places.isEmpty() ? 0 : 1) + (minYears == 0 ? 0 : 1);
        if (of == 0) return List.of();
        int limit = Math.max(1, Math.min(q.limit() == null ? 25 : q.limit(), MAX_LIMIT));

        List<List<String>> wanted = new ArrayList<>();
        if (!titles.isEmpty()) wanted.add(titles);
        wanted.addAll(groups);
        List<String> wishes = new ArrayList<>(wanted.stream().map(CandidateSearchIndex::anySkill).filter(w -> w != null).toList());
        // Living in the right city is no match by itself: a title or skill must be there too.
        String needed = wishes.isEmpty() ? null : "(" + String.join("|", wishes) + ")";
        if (needed == null) return List.of();
        if (!places.isEmpty()) wishes.add(CandidateSearchIndex.place(places));
        if (minYears > 0) wishes.add(CandidateSearchIndex.atLeastYears(minYears));
        List<UUID> found =
                index.find(tenant, wishes, List.of(), needed, exclude.isEmpty() ? null : CandidateSearchIndex.inRole(exclude));
        if (found.isEmpty()) return List.of();
        List<Row> rows =
                jdbc.query(
                        SQL,
                        new MapSqlParameterSource("tenant", tenant).addValue("ids", found),
                        (rs, i) ->
                                new Row(
                                        rs.getString("id"),
                                        rs.getString("full_name"),
                                        rs.getString("headline"),
                                        rs.getString("location_city"),
                                        rs.getString("location_region"),
                                        rs.getString("location_country"),
                                        rs.getBigDecimal("years"),
                                        rs.getString("availability"),
                                        rs.getTimestamp("updated_at").toInstant(),
                                        rs.getString("role"),
                                        lines(rs.getString("work_skills"), rs.getString("resume_skills")),
                                        rs.getString("body")));

        List<Match> out = new ArrayList<>();
        for (Row r : rows) {
            if (exclude.stream().anyMatch(t -> has(t, Set.of(), r.role()))) continue;
            List<String> matched = new ArrayList<>();
            List<String> missing = new ArrayList<>();
            for (List<String> g : wanted) {
                g.stream()
                        .filter(t -> has(t, r.skills(), r.text()))
                        .findFirst()
                        .ifPresentOrElse(matched::add, () -> missing.add(g.get(0)));
            }
            if (matched.isEmpty()) continue;
            if (!places.isEmpty()) {
                places.stream().filter(p -> livesIn(p, r)).findFirst()
                        .ifPresentOrElse(matched::add, () -> missing.add(places.get(0)));
            }
            if (minYears > 0) {
                boolean met = r.years() != null && r.years().intValue() >= minYears;
                (met ? matched : missing).add(minYears + "+ years");
            }
            out.add(
                    new Match(
                            r.id(),
                            r.fullName(),
                            r.headline(),
                            r.city(),
                            r.region(),
                            r.availability(),
                            matched.size(),
                            of,
                            matched,
                            missing,
                            r.updatedAt()));
        }
        out.sort(
                Comparator.comparingInt(Match::found)
                        .reversed()
                        .thenComparing(Match::updatedAt, Comparator.reverseOrder()));
        return out.size() > limit ? out.subList(0, limit) : out;
    }
}
