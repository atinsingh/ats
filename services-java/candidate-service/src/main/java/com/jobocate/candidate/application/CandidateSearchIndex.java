package com.jobocate.candidate.application;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Finds the people worth scoring among a million without reading their resumes: an index lookup on
 * candidate_search. It picks who to look at; the Fit and Talent rules still decide what each person
 * shows, so their answers do not change. Always one firm.
 */
@Component
public class CandidateSearchIndex {

    /** People read and scored per search. Both screens show at most 50. */
    static final int POOL = 100;
    /** This many matches or more, and walking the newest people finds {@link #POOL} of them quickly. */
    static final int PLENTY = 20_000;
    /** More ways than this to leave words out, and the search goes straight to "any of them". */
    static final int MAX_WAYS = 60;
    /** A count of a very big firm is kept this long; small firms are always counted fresh. */
    static final Duration COUNT_KEPT = Duration.ofMinutes(5);
    static final int BIG_FIRM = 20_000;

    private final NamedParameterJdbcTemplate jdbc;
    private final Map<UUID, Counted> counts = new ConcurrentHashMap<>();

    public CandidateSearchIndex(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record Counts(int people, int unreadable) {}

    private record Hit(UUID id, int matches) {}

    private record Counted(Counts counts, Instant at) {}

    /** Same rule as search_words() in V17. Only a-z, 0-9 and spaces can come out. */
    static String words(String s) {
        return s == null ? "" : s.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9+#]+", " ").trim()
                .replace("+", "plus").replace("#", "sharp");
    }

    /** One wish as a text-search query: any of these words or phrases. Null when nothing can be searched. */
    static String any(List<String> terms) {
        return any(terms, "");
    }

    private static String any(List<String> terms, String mark) {
        String q = terms.stream().map(CandidateSearchIndex::words).filter(w -> !w.isEmpty())
                .map(w -> "(" + java.util.Arrays.stream(w.split(" ")).map(x -> "'" + mark + x + "'")
                        .collect(Collectors.joining("<->")) + ")")
                .distinct().collect(Collectors.joining("|"));
        return q.isEmpty() ? null : "(" + q + ")";
    }

    /** Every spelling of each skill counts, as in the Fit score. */
    static String anySkill(List<String> skills) {
        return any(skills.stream().flatMap(s -> FitService.spellings(s).stream()).toList());
    }

    static String place(List<String> places) {
        return any(places.stream().map(CandidateSearchIndex::words).filter(w -> !w.isEmpty())
                .map(w -> "xplace" + w.replace(" ", "")).toList());
    }

    static String atLeastYears(int years) {
        return "'xyears" + Math.max(1, Math.min(years, 60)) + "'";
    }

    static String inRole(List<String> terms) {
        return any(terms, "xr");
    }

    /**
     * Up to {@link #POOL} people, those with the most wishes first and the newest first among equals.
     *
     * @param wishes each one counts once; {@code best} is tried first and only breaks ties
     * @param needed nobody is found without this, or null
     * @param without left out altogether, or null
     */
    public List<UUID> find(UUID tenant, List<String> wishes, List<String> best, String needed, String without) {
        List<String> all = wishes.stream().filter(w -> w != null).distinct().toList();
        if (all.isEmpty()) return List.of();
        Set<UUID> out = new LinkedHashSet<>();
        for (String step : steps(all, best.stream().filter(w -> w != null).toList())) {
            String q = "'xfirm" + tenant.toString().replace("-", "") + "'&(" + step + ")" + (needed == null ? "" : "&" + needed) + (without == null ? "" : "&!" + without);
            out.addAll(newest(tenant, q));
            if (out.size() >= POOL) break;
        }
        return out.stream().limit(POOL).toList();
    }

    /**
     * The newest matches. The word index is read first. Only when it shows plenty of matches is the
     * firm walked newest first, which is quick exactly then. Left to choose, the planner walks a
     * million people for a word nobody has (19 seconds, measured 2026-12-20).
     */
    private List<UUID> newest(UUID tenant, String q) {
        JdbcTemplate plain = jdbc.getJdbcTemplate(); // the named one reads "&!" as a parameter
        // q is written into the SQL so the planner sees the words. Only quotes, operators and
        // a-z0-9 can be in it (see words()). The settings last until the end of this transaction.
        String match = "doc @@ $q$" + q + "$q$::tsquery";
        plain.execute("SET LOCAL jit = off; SET LOCAL enable_seqscan = off; SET LOCAL enable_bitmapscan = on");
        List<Hit> rows = plain.query(
                "WITH m AS MATERIALIZED (SELECT candidate_profile_id, tenant_id, updated_at FROM candidate_search WHERE "
                        + match + " LIMIT " + PLENTY + ") SELECT candidate_profile_id, count(*) OVER () AS n FROM m"
                        + " WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT " + POOL,
                (rs, i) -> new Hit(rs.getObject(1, UUID.class), rs.getInt(2)),
                tenant);
        if (rows.isEmpty() || rows.getFirst().matches() < PLENTY) return rows.stream().map(Hit::id).toList();
        plain.execute("SET LOCAL enable_bitmapscan = off");
        List<UUID> walked = plain.queryForList(
                "SELECT candidate_profile_id FROM candidate_search WHERE tenant_id = ? AND " + match
                        + " ORDER BY updated_at DESC LIMIT " + POOL, UUID.class, tenant);
        plain.execute("SET LOCAL enable_bitmapscan = on");
        return walked;
    }

    /** All wishes, then all but one, all but two, and so on down to any one of them. */
    static List<String> steps(List<String> wishes, List<String> best) {
        List<String> out = new ArrayList<>();
        if (!best.isEmpty()) out.add(String.join("&", wishes) + "&" + String.join("&", best));
        for (int keep = wishes.size(); keep > 1; keep--) {
            List<String> ways = choose(wishes, keep);
            if (ways == null) break;
            out.add(String.join("|", ways));
        }
        out.add(String.join("|", wishes));
        return out;
    }

    /** Every way to keep this many wishes, or null when there are too many ways. */
    private static List<String> choose(List<String> wishes, int keep) {
        long ways = 1;
        int drop = wishes.size() - keep;
        for (int i = 1; i <= drop; i++) ways = ways * (wishes.size() - drop + i) / i;
        if (ways > MAX_WAYS) return null;
        List<String> out = new ArrayList<>();
        choose(wishes, keep, 0, new ArrayList<>(), out);
        return out;
    }

    private static void choose(List<String> wishes, int keep, int from, List<String> picked, List<String> out) {
        if (picked.size() == keep) {
            out.add("(" + String.join("&", picked) + ")");
            return;
        }
        for (int i = from; i <= wishes.size() - (keep - picked.size()); i++) {
            picked.add(wishes.get(i));
            choose(wishes, keep, i + 1, picked, out);
            picked.removeLast();
        }
    }

    /** People whose name, email, headline or city has every word typed, or nearly, newest first. */
    public List<UUID> named(UUID tenant, String typed, int limit) {
        List<String> parts = java.util.Arrays.stream(typed.trim().split("\\s+")).filter(p -> !p.isEmpty()).limit(6).toList();
        if (parts.isEmpty()) return List.of();
        MapSqlParameterSource p = new MapSqlParameterSource("t", tenant).addValue("n", limit).addValue("typed", typed.trim());
        StringBuilder where = new StringBuilder();
        for (int i = 0; i < parts.size(); i++) {
            p.addValue("w" + i, "%" + parts.get(i).replaceAll("([\\\\%_])", "\\\\$1") + "%");
            where.append(" AND who LIKE search_fold(:w").append(i).append(")");
        }
        List<UUID> exact = jdbc.queryForList(
                "SELECT candidate_profile_id FROM candidate_search WHERE tenant_id = :t" + where
                        + " ORDER BY updated_at DESC LIMIT :n", p, UUID.class);
        if (!exact.isEmpty() || typed.trim().length() < 4) return exact;
        return jdbc.queryForList(
                "SELECT candidate_profile_id FROM candidate_search WHERE tenant_id = :t AND search_fold(:typed) <% who"
                        + " ORDER BY word_similarity(search_fold(:typed), who) DESC LIMIT :n", p, UUID.class);
    }

    public Counts counts(UUID tenant) {
        Counted kept = counts.get(tenant);
        if (kept != null && kept.at().plus(COUNT_KEPT).isAfter(Instant.now())) return kept.counts();
        Counts now = jdbc.queryForObject(
                "SELECT count(*) AS n, count(*) FILTER (WHERE NOT readable) AS u FROM candidate_search WHERE tenant_id = :t",
                new MapSqlParameterSource("t", tenant), (rs, i) -> new Counts(rs.getInt("n"), rs.getInt("u")));
        if (now.people() >= BIG_FIRM) counts.put(tenant, new Counted(now, Instant.now()));
        else counts.remove(tenant);
        return now;
    }
}
