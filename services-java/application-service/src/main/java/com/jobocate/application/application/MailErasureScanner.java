package com.jobocate.application.application;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.application.CandidateErasureService.Fingerprints;
import com.jobocate.application.mail.DomainNames;
import com.jobocate.platform.privacy.NameFold;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * IATS-273: finds mail that names an erased person, from the keyed fingerprints in
 * {@code candidate.erased} (JOBOCATE_ERASURE_KEY). The person's own threads are deleted before this
 * runs; what is left is scanned in pages of {@link #PAGE} rows. Conservative by design:
 *
 * <ul>
 *   <li>Only the person's own email address acts. Mail no submittal claimed that carries it is
 *       deleted; other mail that carries it is redacted ("[removed]") and flagged for a person to
 *       check, and so are that thread's subject and contact name. A pending send of a redacted
 *       message is cancelled and its stored bytes cleared.
 *   <li>A name alone (full, or first and last) never deletes or redacts: the message is flagged
 *       ({@code erasure_review}).
 *   <li>The firm's own addresses (its sending domain, reply host and recruiters' copy addresses) and
 *       its client contacts are never treated as the person's address.
 *   <li>If more than {@link #MAX_ACTIONS} messages would be deleted or redacted, none is: all are
 *       flagged for review instead, because that many matches more likely means a wrong match.
 * </ul>
 *
 * Addresses are found outwards from each '@' within fixed bounds (64 before, 255 after), trying a
 * bounded set of start and end points, so no input can make the scan slow.
 */
@Component
public class MailErasureScanner {

    private static final Logger log = LoggerFactory.getLogger(MailErasureScanner.class);
    public static final int PAGE = 500;
    public static final int MAX_ACTIONS = 5;
    static final int MAX_LOCAL = 64;
    static final int MAX_DOMAIN = 255;
    static final int MAX_END_TRIMS = 8;
    static final int MAX_MIDDLE_NAMES = 2;
    static final String REMOVED = "[removed]";
    private static final String LOCAL_CHARS = "!#$%&'*+/=?^_`{|}~.-";
    private static final List<String> FIELDS = List.of("from_address", "from_name", "to_addresses", "subject", "body_text");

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

    /** What one text says about the person: an address match, a name match, and what to redact. */
    record Found(boolean email, boolean name, List<Span> redact) {}

    private enum Kind { DELETE, REDACT, FLAG }

    private record Plan(UUID id, Kind kind, UUID threadId, boolean outbound, MapSqlParameterSource values) {}

    /** The firm's domains, and whether the erased person's address is one of the firm's or a client's. */
    record Excluded(List<String> domains, boolean personIsExcluded) {}

    public Outcome scan(UUID tenant, Fingerprints fp) {
        if (fp == null || !fp.present()) return new Outcome(0, 0, 0);
        if (fingerprinter == null || !fingerprinter.kid().equals(fp.kid())) {
            log.warn("candidate.erased fingerprints use key {} but this service has {}; mail not scanned",
                    fp.kid(), fingerprinter == null ? "none" : fingerprinter.kid());
            return new Outcome(0, 0, 0);
        }
        Excluded ex = excluded(tenant, fp);
        List<Plan> plans = new ArrayList<>();
        int acting = 0;
        boolean first = true;
        UUID after = new UUID(0, 0);
        while (true) {
            List<Map<String, Object>> rows = jdbc.queryForList(
                    """
                    SELECT id, submittal_id, thread_id, direction, route, from_address, from_name, to_addresses, subject,
                           body_text, attachments::text AS attachments
                      FROM mail_messages WHERE tenant_id = :t AND (:first OR id > :after) ORDER BY id LIMIT :n
                    """,
                    new MapSqlParameterSource("t", tenant).addValue("first", first).addValue("after", after).addValue("n", PAGE));
            if (rows.isEmpty()) break;
            first = false;
            after = (UUID) rows.get(rows.size() - 1).get("id");
            for (Map<String, Object> r : rows) {
                // Past the limit only ids are kept: everything will be flagged, nothing changed.
                Plan p = plan(tenant, fp, ex, r, acting <= MAX_ACTIONS);
                if (p == null) continue;
                if (p.kind() != Kind.FLAG) acting++;
                plans.add(p);
            }
            if (rows.size() < PAGE) break;
        }
        if (acting > MAX_ACTIONS) {
            log.warn("erasure would delete or redact {} messages in tenant {}; all flagged for review instead", acting, tenant);
            for (Plan p : plans) flag(tenant, p.id());
            return new Outcome(0, 0, plans.size());
        }
        int deleted = 0;
        int redacted = 0;
        int flagged = 0;
        Set<UUID> threads = new LinkedHashSet<>();
        for (Plan p : plans) {
            switch (p.kind()) {
                case DELETE -> {
                    dropProposals(tenant, p.id());
                    jdbc.update("DELETE FROM mail_messages WHERE tenant_id = :t AND id = :id",
                            new MapSqlParameterSource("t", tenant).addValue("id", p.id()));
                    deleted++;
                }
                case REDACT -> {
                    dropProposals(tenant, p.id());
                    jdbc.update(
                            """
                            UPDATE mail_messages SET from_address = :from_address, from_name = :from_name,
                                   to_addresses = :to_addresses, subject = :subject, body_text = :body_text,
                                   attachments = CAST(:att AS jsonb), proposal_span = NULL, erasure_review = true
                             WHERE tenant_id = :t AND id = :id
                            """, p.values());
                    if (p.outbound()) cancelSend(tenant, p.id());
                    if (p.threadId() != null) threads.add(p.threadId());
                    redacted++;
                }
                case FLAG -> {
                    flag(tenant, p.id());
                    flagged++;
                }
            }
        }
        for (UUID thread : threads) redactThread(tenant, fp, ex, thread);
        return new Outcome(deleted, redacted, flagged);
    }

    private Plan plan(UUID tenant, Fingerprints fp, Excluded ex, Map<String, Object> r, boolean keepValues) {
        UUID id = (UUID) r.get("id");
        Map<String, String> text = new LinkedHashMap<>();
        for (String k : FIELDS) text.put(k, (String) r.get(k));
        List<Map<String, Object>> attachments = attachments((String) r.get("attachments"));
        Map<String, Found> found = new LinkedHashMap<>();
        text.forEach((k, v) -> found.put(k, find(tenant, v, fp, ex)));
        List<Found> files = new ArrayList<>();
        for (Map<String, Object> a : attachments) files.add(find(tenant, String.valueOf(a.getOrDefault("filename", "")), fp, ex));
        List<Found> all = new ArrayList<>(found.values());
        all.addAll(files);
        boolean email = all.stream().anyMatch(Found::email);
        boolean name = all.stream().anyMatch(Found::name);
        if (!email && !name) return null;
        UUID thread = (UUID) r.get("thread_id");
        boolean outbound = "OUTBOUND".equals(r.get("direction"));
        if (!email) return new Plan(id, Kind.FLAG, thread, outbound, null);
        boolean unmatched = r.get("submittal_id") == null && thread == null && !"CALL".equals(r.get("route"));
        if (unmatched) return new Plan(id, Kind.DELETE, null, outbound, null);
        if (!keepValues) return new Plan(id, Kind.REDACT, thread, outbound, null);
        MapSqlParameterSource p = new MapSqlParameterSource("t", tenant).addValue("id", id);
        for (Map.Entry<String, String> e : text.entrySet()) {
            Found f = found.get(e.getKey());
            String v = e.getValue();
            if ("from_address".equals(e.getKey())) p.addValue(e.getKey(), f.email() ? null : v);
            else p.addValue(e.getKey(), f.redact().isEmpty() ? v : redact(v, f.redact()));
        }
        for (int i = 0; i < attachments.size(); i++) {
            Found f = files.get(i);
            if (!f.redact().isEmpty()) {
                attachments.get(i).put("filename", redact(String.valueOf(attachments.get(i).get("filename")), f.redact()));
            }
        }
        p.addValue("att", r.get("attachments") == null ? null : write(attachments));
        return new Plan(id, Kind.REDACT, thread, outbound, p);
    }

    /** The thread's own subject and contact name, once one of its messages carried the person's address. */
    private void redactThread(UUID tenant, Fingerprints fp, Excluded ex, UUID thread) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT subject, client_name FROM mail_threads WHERE tenant_id = :t AND id = :id",
                new MapSqlParameterSource("t", tenant).addValue("id", thread));
        if (rows.isEmpty()) return;
        String subject = (String) rows.get(0).get("subject");
        String name = (String) rows.get(0).get("client_name");
        Found s = find(tenant, subject, fp, ex, true);
        Found n = find(tenant, name, fp, ex, true);
        jdbc.update("UPDATE mail_threads SET subject = :s, client_name = :n WHERE tenant_id = :t AND id = :id",
                new MapSqlParameterSource("t", tenant).addValue("id", thread)
                        .addValue("s", s.redact().isEmpty() ? subject : redact(subject, s.redact()))
                        .addValue("n", n.redact().isEmpty() ? name : redact(name, n.redact())));
    }

    /** A redacted outbound message is never sent as it was: pending sends are cancelled, stored bytes cleared. */
    private void cancelSend(UUID tenant, UUID mailId) {
        jdbc.update(
                """
                UPDATE mail_outbox SET raw = NULL,
                       failed_at = CASE WHEN sent_at IS NULL THEN coalesce(failed_at, now()) ELSE failed_at END,
                       last_error = CASE WHEN sent_at IS NULL THEN 'cancelled: candidate erased' ELSE last_error END
                 WHERE tenant_id = :t AND mail_message_id = :m
                """, new MapSqlParameterSource("t", tenant).addValue("m", mailId));
    }

    private void flag(UUID tenant, UUID id) {
        jdbc.update("UPDATE mail_messages SET erasure_review = true WHERE tenant_id = :t AND id = :id",
                new MapSqlParameterSource("t", tenant).addValue("id", id));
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

    /**
     * The firm's domains, and its recruiters' copy addresses and client contacts' addresses. If the
     * erased person's address is one of those (a colleague, or a client contact), it is never used.
     */
    private Excluded excluded(UUID tenant, Fingerprints fp) {
        MapSqlParameterSource t = new MapSqlParameterSource("t", tenant);
        List<String> domains = new ArrayList<>();
        for (Map<String, Object> d : jdbc.queryForList(
                "SELECT domain, reply_subdomain FROM agency_mail_domains WHERE tenant_id = :t", t)) {
            domains.add((String) d.get("domain"));
            domains.add((String) d.get("reply_subdomain"));
        }
        boolean person = false;
        if (fp.email() != null) {
            Set<String> known = new HashSet<>();
            known.addAll(jdbc.queryForList(
                    "SELECT copy_to FROM agency_mail_senders WHERE tenant_id = :t AND copy_to IS NOT NULL", t, String.class));
            known.addAll(jdbc.queryForList(
                    "SELECT DISTINCT client_email FROM mail_threads WHERE tenant_id = :t AND client_email IS NOT NULL", t, String.class));
            for (String a : known) {
                if (fp.email().equals(fingerprinter.email(tenant, a))) {
                    person = true;
                    break;
                }
            }
        }
        return new Excluded(domains, person);
    }

    Found find(UUID tenant, String text, Fingerprints fp, Excluded ex) {
        return find(tenant, text, fp, ex, false);
    }

    /** {@code nameRedactable}: names may be redacted here because an address already matched. */
    Found find(UUID tenant, String text, Fingerprints fp, Excluded ex, boolean nameRedactable) {
        if (text == null || text.isEmpty()) return new Found(false, false, List.of());
        List<Span> emailSpans = new ArrayList<>();
        if (fp.email() != null && !ex.personIsExcluded()) {
            for (List<Span> variants : addressCandidates(text)) {
                for (Span v : variants) {
                    String a = text.substring(v.start(), v.end());
                    if (ex.domains().stream().anyMatch(d -> DomainNames.onDomain(a, d))) continue;
                    if (fp.email().equals(fingerprinter.email(tenant, a))) {
                        emailSpans.add(v);
                        break;
                    }
                }
            }
        }
        List<Span> nameSpans = new ArrayList<>();
        if (fp.name() != null || fp.firstLast() != null) {
            List<NameFold.Token> tokens = NameFold.tokens(text);
            List<String> words = tokens.stream().map(NameFold.Token::word).toList();
            int n = fp.nameWords();
            for (int i = 0; i < tokens.size(); i++) {
                if (fp.name() != null && n > 0 && i + n <= tokens.size()
                        && fp.name().equals(fingerprinter.words(tenant, words.subList(i, i + n)))) {
                    nameSpans.add(new Span(tokens.get(i).start(), tokens.get(i + n - 1).end()));
                }
                if (fp.firstLast() != null) {
                    for (int j = i + 1; j <= Math.min(i + 1 + MAX_MIDDLE_NAMES, tokens.size() - 1); j++) {
                        if (fp.firstLast().equals(fingerprinter.firstLast(tenant, words.get(i), words.get(j)))) {
                            nameSpans.add(new Span(tokens.get(i).start(), tokens.get(j).end()));
                        }
                    }
                }
            }
        }
        boolean email = !emailSpans.isEmpty();
        // A name is redacted only next to an address match (here or on the thread), never a weak one.
        boolean strong = !fp.nameWeak() && fp.nameWords() >= 2;
        List<Span> redact = new ArrayList<>(emailSpans);
        if ((email || nameRedactable) && strong) redact.addAll(nameSpans);
        return new Found(email, !nameSpans.isEmpty(), redact);
    }

    /**
     * For each '@', the candidate addresses around it, longest first: every start after a
     * punctuation character of the local part (so a quote, star or slash before the address is left
     * out), crossed with the end trimmed of trailing '-' and '.'. All bounded.
     */
    static List<List<Span>> addressCandidates(String text) {
        List<List<Span>> out = new ArrayList<>();
        int at = text.indexOf('@');
        while (at >= 0) {
            int s0 = at;
            while (s0 > 0 && at - s0 < MAX_LOCAL && localChar(text.charAt(s0 - 1))) s0--;
            int e0 = at + 1;
            while (e0 < text.length() && e0 - at - 1 < MAX_DOMAIN && domainChar(text.charAt(e0))) e0++;
            List<Integer> starts = new ArrayList<>();
            starts.add(s0);
            for (int k = s0; k < at - 1; k++) {
                if (!Character.isLetterOrDigit(text.charAt(k))) starts.add(k + 1);
            }
            List<Integer> ends = new ArrayList<>();
            int e = e0;
            ends.add(e);
            for (int k = 0; k < MAX_END_TRIMS && e > at + 1 && (text.charAt(e - 1) == '-' || text.charAt(e - 1) == '.'); k++) {
                e--;
                ends.add(e);
            }
            List<Span> variants = new ArrayList<>();
            for (int s : starts) {
                for (int end : ends) {
                    if (s < at && end > at + 1 && validDomain(text.substring(at + 1, end))) variants.add(new Span(s, end));
                }
            }
            if (!variants.isEmpty()) out.add(variants);
            at = text.indexOf('@', at + 1);
        }
        return out;
    }

    /** The longest candidate around each '@'. */
    static List<Span> addresses(String text) {
        return addressCandidates(text).stream().map(v -> v.get(0)).toList();
    }

    private static boolean validDomain(String d) {
        return d.indexOf('.') > 0 && !d.startsWith("-") && !d.endsWith(".") && !d.endsWith("-");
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
