package com.jobocate.application.application;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.application.CandidateErasureService.Fingerprints;
import com.jobocate.platform.privacy.NameFold;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * IATS-273: finds mail that names an erased person, from the keyed fingerprints in
 * {@code candidate.erased} (JOBOCATE_ERASURE_KEY). The person's own threads are deleted before this
 * runs; what is left is scanned in pages of {@link #PAGE} rows.
 *
 * <ul>
 *   <li>Mail no submittal claimed (forwarding and review inboxes) that has their address, or their
 *       full name, or their first and last name, is deleted.
 *   <li>Mail on other people's threads that names them is redacted ("[removed]") and flagged for a
 *       person to check ({@code erasure_review}).
 *   <li>A weak name (one word, or under six letters) never deletes or redacts on its own: only an
 *       address does. A weak name match is flagged.
 * </ul>
 *
 * The address scan works outwards from each '@' with fixed bounds (64 characters before, 255
 * after), so no input can make it slow.
 */
@Component
public class MailErasureScanner {

    private static final Logger log = LoggerFactory.getLogger(MailErasureScanner.class);
    public static final int PAGE = 500;
    static final int MAX_LOCAL = 64;
    static final int MAX_DOMAIN = 255;
    static final int MAX_MIDDLE_NAMES = 2;
    static final String REMOVED = "[removed]";
    private static final Pattern WORD = Pattern.compile("[\\p{L}\\p{N}\\p{M}]+");
    private static final String LOCAL_CHARS = "!#$%&'*+/=?^_`{|}~.-";

    private final NamedParameterJdbcTemplate jdbc;
    private final ObjectMapper json;
    private final NameFold.Fingerprinter fingerprinter;

    public MailErasureScanner(NamedParameterJdbcTemplate jdbc, ObjectMapper json,
                              @Value("${jobocate.erasure-key:}") String erasureKey) {
        this.jdbc = jdbc;
        this.json = json;
        this.fingerprinter = NameFold.Fingerprinter.fromBase64(erasureKey);
        if (fingerprinter == null) {
            log.warn("JOBOCATE_ERASURE_KEY is not set: unmatched mail is not erased early (90-day purge only).");
        }
    }

    public record Outcome(int deleted, int redacted, int flagged) {}

    record Span(int start, int end) {}

    /** What one text says about the person. */
    record Found(boolean email, boolean strongName, boolean weakName, List<Span> spans) {
        boolean any() {
            return email || strongName || weakName;
        }
    }

    public Outcome scan(UUID tenant, Fingerprints fp) {
        if (fp == null || !fp.present()) return new Outcome(0, 0, 0);
        if (fingerprinter == null || !fingerprinter.kid().equals(fp.kid())) {
            log.warn("candidate.erased fingerprints use key {} but this service has {}; mail not scanned",
                    fp.kid(), fingerprinter == null ? "none" : fingerprinter.kid());
            return new Outcome(0, 0, 0);
        }
        int deleted = 0;
        int redacted = 0;
        int flagged = 0;
        UUID after = new UUID(Long.MIN_VALUE, Long.MIN_VALUE);
        boolean first = true;
        while (true) {
            List<Map<String, Object>> rows = jdbc.queryForList(
                    """
                    SELECT id, submittal_id, thread_id, route, from_address, from_name, to_addresses, subject, body_text,
                           attachments::text AS attachments
                      FROM mail_messages WHERE tenant_id = :t AND (:first OR id > :after) ORDER BY id LIMIT :n
                    """,
                    new MapSqlParameterSource("t", tenant).addValue("first", first).addValue("after", after).addValue("n", PAGE));
            if (rows.isEmpty()) break;
            first = false;
            after = (UUID) rows.get(rows.size() - 1).get("id");
            for (Map<String, Object> r : rows) {
                switch (apply(tenant, fp, r)) {
                    case 'd' -> deleted++;
                    case 'r' -> redacted++;
                    case 'f' -> flagged++;
                    default -> { }
                }
            }
            if (rows.size() < PAGE) break;
        }
        return new Outcome(deleted, redacted, flagged);
    }

    /** 'd' deleted, 'r' redacted and flagged, 'f' flagged only, '-' nothing. */
    private char apply(UUID tenant, Fingerprints fp, Map<String, Object> r) {
        UUID id = (UUID) r.get("id");
        Map<String, String> text = new LinkedHashMap<>();
        for (String k : List.of("from_address", "from_name", "to_addresses", "subject", "body_text")) {
            text.put(k, (String) r.get(k));
        }
        List<Map<String, Object>> attachments = attachments((String) r.get("attachments"));
        Map<String, Found> found = new LinkedHashMap<>();
        text.forEach((k, v) -> found.put(k, find(tenant, v, fp)));
        List<Found> files = new ArrayList<>();
        for (Map<String, Object> a : attachments) files.add(find(tenant, String.valueOf(a.getOrDefault("filename", "")), fp));
        List<Found> all = new ArrayList<>(found.values());
        all.addAll(files);
        boolean decisive = all.stream().anyMatch(f -> f.email() || f.strongName());
        boolean weak = all.stream().anyMatch(Found::weakName);
        if (!decisive && !weak) return '-';
        boolean unmatched = r.get("submittal_id") == null && r.get("thread_id") == null && !"CALL".equals(r.get("route"));
        dropProposals(tenant, id);
        if (unmatched && decisive) {
            jdbc.update("DELETE FROM mail_messages WHERE tenant_id = :t AND id = :id", new MapSqlParameterSource("t", tenant).addValue("id", id));
            return 'd';
        }
        if (!decisive) {
            jdbc.update("UPDATE mail_messages SET erasure_review = true, proposal_span = NULL WHERE tenant_id = :t AND id = :id",
                    new MapSqlParameterSource("t", tenant).addValue("id", id));
            return 'f';
        }
        MapSqlParameterSource p = new MapSqlParameterSource("t", tenant).addValue("id", id);
        for (Map.Entry<String, String> e : text.entrySet()) {
            Found f = found.get(e.getKey());
            String v = e.getValue();
            if ("from_address".equals(e.getKey())) {
                p.addValue(e.getKey(), f.email() ? null : v);
            } else {
                p.addValue(e.getKey(), f.spans().isEmpty() ? v : redact(v, f.spans()));
            }
        }
        for (int i = 0; i < attachments.size(); i++) {
            Found f = files.get(i);
            if (!f.spans().isEmpty()) attachments.get(i).put("filename", redact(String.valueOf(attachments.get(i).get("filename")), f.spans()));
        }
        p.addValue("att", attachments.isEmpty() && r.get("attachments") == null ? null : write(attachments));
        jdbc.update(
                """
                UPDATE mail_messages SET from_address = :from_address, from_name = :from_name, to_addresses = :to_addresses,
                       subject = :subject, body_text = :body_text, attachments = CAST(:att AS jsonb), proposal_span = NULL,
                       erasure_review = true
                 WHERE tenant_id = :t AND id = :id
                """, p);
        return 'r';
    }

    /** The AI proposal read from this mail holds its text; it goes with its outbox rows. */
    private void dropProposals(UUID tenant, UUID mailId) {
        MapSqlParameterSource m = new MapSqlParameterSource("t", tenant).addValue("m", mailId);
        List<UUID> artifacts = jdbc.queryForList(
                "SELECT id FROM ai_artifacts WHERE tenant_id = :t AND subject_entity_type = 'INBOUND_MAIL' AND subject_entity_id = :m",
                m, UUID.class);
        if (artifacts.isEmpty()) return;
        MapSqlParameterSource a = new MapSqlParameterSource("t", tenant).addValue("a", artifacts);
        jdbc.update("DELETE FROM application_event_outbox WHERE tenant_id = :t AND aggregate_type = 'AiArtifact' AND aggregate_id IN (:a)", a);
        jdbc.update("DELETE FROM ai_artifacts WHERE tenant_id = :t AND id IN (:a)", a);
    }

    Found find(UUID tenant, String text, Fingerprints fp) {
        if (text == null || text.isEmpty()) return new Found(false, false, false, List.of());
        List<Span> spans = new ArrayList<>();
        boolean email = false;
        if (fp.email() != null) {
            for (Span s : addresses(text)) {
                if (fp.email().equals(fingerprinter.email(tenant, text.substring(s.start(), s.end())))) {
                    email = true;
                    spans.add(s);
                }
            }
        }
        boolean name = false;
        if (fp.name() != null || fp.firstLast() != null) {
            List<String> folded = new ArrayList<>();
            List<Span> at = new ArrayList<>();
            Matcher w = WORD.matcher(text);
            while (w.find()) {
                String f = String.join("", NameFold.words(w.group()));
                if (f.isEmpty()) continue;
                folded.add(f);
                at.add(new Span(w.start(), w.end()));
            }
            int n = fp.nameWords();
            for (int i = 0; i < folded.size(); i++) {
                if (fp.name() != null && n > 0 && i + n <= folded.size()
                        && fp.name().equals(fingerprinter.words(tenant, folded.subList(i, i + n)))) {
                    name = true;
                    spans.add(new Span(at.get(i).start(), at.get(i + n - 1).end()));
                }
                if (fp.firstLast() != null) {
                    for (int j = i + 1; j <= Math.min(i + 1 + MAX_MIDDLE_NAMES, folded.size() - 1); j++) {
                        if (fp.firstLast().equals(fingerprinter.firstLast(tenant, folded.get(i), folded.get(j)))) {
                            name = true;
                            spans.add(new Span(at.get(i).start(), at.get(j).end()));
                        }
                    }
                }
            }
        }
        boolean weak = fp.nameWeak() || fp.nameWords() < 2;
        boolean strong = name && !weak;
        // A weak name match is only flagged: its spans are not redacted.
        List<Span> kept = strong ? spans : spans.stream().filter(s -> isAddress(text, s)).toList();
        return new Found(email, strong, name && weak, kept);
    }

    /** Candidate addresses, found outwards from each '@' within fixed bounds: linear in the text. */
    static List<Span> addresses(String text) {
        List<Span> out = new ArrayList<>();
        int at = text.indexOf('@');
        while (at >= 0) {
            int s = at;
            while (s > 0 && at - s < MAX_LOCAL && localChar(text.charAt(s - 1))) s--;
            int e = at + 1;
            while (e < text.length() && e - at - 1 < MAX_DOMAIN && domainChar(text.charAt(e))) e++;
            while (s < at && text.charAt(s) == '.') s++;
            while (e > at + 1 && text.charAt(e - 1) == '.') e--;
            if (s < at && e > at + 1 && text.substring(at + 1, e).indexOf('.') > 0) out.add(new Span(s, e));
            at = text.indexOf('@', at + 1);
        }
        return out;
    }

    private static boolean isAddress(String text, Span s) {
        return text.substring(s.start(), s.end()).indexOf('@') > 0;
    }

    private static boolean localChar(char c) {
        return (c < 128 && Character.isLetterOrDigit(c)) || LOCAL_CHARS.indexOf(c) >= 0;
    }

    private static boolean domainChar(char c) {
        return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '.' || c == '-';
    }

    static String redact(String text, List<Span> spans) {
        List<Span> sorted = new ArrayList<>(spans);
        sorted.sort(Comparator.comparingInt(Span::start));
        StringBuilder out = new StringBuilder();
        int pos = 0;
        for (Span s : sorted) {
            if (s.end() <= pos) continue;
            out.append(text, pos, Math.max(pos, s.start())).append(REMOVED);
            pos = s.end();
        }
        return out.append(text.substring(pos)).toString();
    }

    private List<Map<String, Object>> attachments(String raw) {
        if (raw == null || raw.isBlank() || "null".equals(raw)) return new ArrayList<>();
        try {
            return new ArrayList<>(json.readValue(raw, new TypeReference<List<Map<String, Object>>>() {}));
        } catch (Exception e) {
            return new ArrayList<>();
        }
    }

    private String write(List<Map<String, Object>> attachments) {
        try {
            return json.writeValueAsString(attachments);
        } catch (Exception e) {
            return null;
        }
    }
}
