package com.jobocate.candidate.application;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Stores each parsed resume's text sketch and finds other people in the same firm whose resume text
 * is mostly the same (IATS-223). Always scoped to one tenant.
 */
@Component
public class TextSketchIndex {

    private static final Logger log = LoggerFactory.getLogger(TextSketchIndex.class);
    /** Estimated share of identical 5-word phrases above which two resumes count as "mostly the same". */
    public static final double SIMILAR = 0.6;
    /** A candidate must share at least this many sketch hashes before the exact estimate is worked out. */
    static final int MIN_SHARED = 20;
    /** A phrase in more resumes than this is boilerplate ("references available on request"): only this many are compared. */
    static final int MAX_PER_PHRASE = 200;
    static final int BACKFILL_BATCH = 500;

    private final NamedParameterJdbcTemplate jdbc;

    public TextSketchIndex(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional
    public void store(UUID tenantId, UUID candidateId, UUID resumeId, String text) {
        if (tenantId == null) return;
        MapSqlParameterSource p = new MapSqlParameterSource("r", resumeId);
        jdbc.update("DELETE FROM resume_text_sketches WHERE resume_id = :r", p);
        List<Long> sketch = TextSketch.of(text);
        if (sketch.isEmpty()) return;
        MapSqlParameterSource[] rows = sketch.stream()
                .map(h -> new MapSqlParameterSource("r", resumeId).addValue("t", tenantId).addValue("c", candidateId).addValue("h", h))
                .toArray(MapSqlParameterSource[]::new);
        jdbc.batchUpdate(
                "INSERT INTO resume_text_sketches (resume_id, tenant_id, candidate_profile_id, h) VALUES (:r, :t, :c, :h) ON CONFLICT DO NOTHING",
                rows);
    }

    /** Other people in the firm with a resume whose text is mostly the same as one of this person's. */
    @Transactional(readOnly = true)
    public List<UUID> similarPeople(UUID tenantId, UUID candidateId) {
        MapSqlParameterSource p = new MapSqlParameterSource("t", tenantId).addValue("c", candidateId).addValue("min", MIN_SHARED).addValue("cap", MAX_PER_PHRASE);
        Map<UUID, List<Long>> mine = sketches(
                "SELECT resume_id, h FROM resume_text_sketches WHERE tenant_id = :t AND candidate_profile_id = :c", p);
        if (mine.isEmpty()) return List.of();
        List<Map<String, Object>> candidates = jdbc.queryForList(
                """
                SELECT o.resume_id, o.candidate_profile_id FROM resume_text_sketches me
                  JOIN LATERAL (
                    SELECT s.resume_id, s.candidate_profile_id FROM resume_text_sketches s
                     WHERE s.tenant_id = me.tenant_id AND s.h = me.h AND s.candidate_profile_id <> me.candidate_profile_id
                     LIMIT :cap) o ON true
                  JOIN candidate_profiles op ON op.id = o.candidate_profile_id AND op.deleted_at IS NULL
                 WHERE me.tenant_id = :t AND me.candidate_profile_id = :c
                 GROUP BY me.resume_id, o.resume_id, o.candidate_profile_id
                HAVING count(*) >= :min
                """,
                p);
        if (candidates.isEmpty()) return List.of();
        List<UUID> otherResumes = candidates.stream().map(r -> (UUID) r.get("resume_id")).toList();
        Map<UUID, List<Long>> theirs = sketches(
                "SELECT resume_id, h FROM resume_text_sketches WHERE tenant_id = :t AND resume_id IN (:ids)",
                new MapSqlParameterSource("t", tenantId).addValue("ids", otherResumes));
        List<UUID> out = new ArrayList<>();
        for (Map<String, Object> row : candidates) {
            UUID person = (UUID) row.get("candidate_profile_id");
            List<Long> other = theirs.getOrDefault((UUID) row.get("resume_id"), List.of());
            boolean close = mine.values().stream().anyMatch(m -> TextSketch.similarity(m, other) >= SIMILAR);
            if (close && !out.contains(person)) out.add(person);
        }
        return out;
    }

    private Map<UUID, List<Long>> sketches(String sql, MapSqlParameterSource p) {
        Map<UUID, List<Long>> out = new LinkedHashMap<>();
        jdbc.query(sql, p, rs -> {
            out.computeIfAbsent(rs.getObject("resume_id", UUID.class), k -> new ArrayList<>()).add(rs.getLong("h"));
        });
        return out;
    }

    /** Resumes parsed before IATS-223 get their sketch once, in batches, after start-up. */
    @EventListener(ApplicationReadyEvent.class)
    public void startBackfill() {
        Thread.ofVirtual().name("text-sketch-backfill").start(this::backfill);
    }

    void backfill() {
        try {
            int done = 0;
            while (true) {
                List<Map<String, Object>> rows = jdbc.queryForList(
                        """
                        SELECT r.id, r.tenant_id, r.candidate_profile_id, f.parsed_text FROM resumes r
                          JOIN resume_parsed_fields f ON f.resume_id = r.id
                         WHERE r.tenant_id IS NOT NULL AND coalesce(f.parsed_text, '') <> ''
                           AND NOT EXISTS (SELECT 1 FROM resume_text_sketches s WHERE s.resume_id = r.id)
                           AND NOT EXISTS (SELECT 1 FROM resume_text_sketch_skips k WHERE k.resume_id = r.id)
                         LIMIT :n
                        """,
                        new MapSqlParameterSource("n", BACKFILL_BATCH));
                if (rows.isEmpty()) break;
                for (Map<String, Object> r : rows) {
                    UUID id = (UUID) r.get("id");
                    String text = (String) r.get("parsed_text");
                    if (TextSketch.of(text).isEmpty()) {
                        jdbc.update("INSERT INTO resume_text_sketch_skips (resume_id) VALUES (:r) ON CONFLICT DO NOTHING",
                                new MapSqlParameterSource("r", id));
                    } else {
                        store((UUID) r.get("tenant_id"), (UUID) r.get("candidate_profile_id"), id, text);
                    }
                }
                done += rows.size();
            }
            if (done > 0) log.info("Text sketches backfilled for {} resumes", done);
        } catch (RuntimeException e) {
            log.warn("Text sketch backfill stopped: {}", e.getMessage());
        }
    }
}
