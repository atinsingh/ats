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
 * runs; what is left is scanned in pages of {@link #PAGE} rows.
 *
 * <ul>
 *   <li>The person's exact address always acts. Mail no submittal claimed that carries it is
 *       deleted; other mail is redacted ("[removed]": the address and any strong name in that
 *       message), with the thread's subject and contact name. Proposals read from it go, with their
 *       outbox rows, and a pending send of it is cancelled and its stored bytes cleared.
 *   <li>If more than {@link #MAX_DELETES} messages would be deleted, they are redacted instead and
 *       flagged {@code bulk_delete}, because that many more likely means a wrong match.
 *   <li>A strong name alone is redacted and flagged {@code name_only}; a weak (short or one-word)
 *       name is flagged {@code weak_name}. A name never deletes.
 *   <li>Addresses on the firm's verified domains and its client contacts' addresses are excluded:
 *       a match on one is flagged {@code excluded_address} and logged, never silently ignored.
 * </ul>
 *
 * Flagged mail waits in the erasure review queue (MailErasureReview) for an admin. Addresses are
 * found outwards from each '@' within fixed bounds (64 before, 255 after), trying a bounded set of
 * start and end points, so no input can make the scan slow.
 */
@Component
public class MailErasureScanner {

    private static final Logger log = LoggerFactory.getLogger(MailErasureScanner.class);
    public static final int PAGE = 500;
    public static final int MAX_DELETES = 5;
    public static final String NAME_ONLY = "name_only";
    public static final String WEAK_NAME = "weak_name";
    public static final String EXCLUDED_ADDRESS = "excluded_address";
    public static final String BULK_DELETE = "bulk_delete";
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

    /** Address and name spans one text holds for the person; {@code excluded}: an address match that is the firm's or a client's. */
    record Found(List<Span> emails, boolean excluded, List<Span> strongNames, boolean weakName) {
        boolean email() {
            return !emails.isEmpty();
        }

        boolean name() {
            return !strongNames.isEmpty() || weakName;
        }
    }

    enum Kind { DELETE, REDACT, FLAG }

    /**
     * The decision for one message: ids and metadata only, never its text, so a large firm is scanned
     * with memory bounded by the number of matches. {@code reason}: why it is flagged, or null.
     */
    record Plan(UUID id, Kind kind, UUID threadId, boolean outbound, String reason) {}

    /** The firm's verified domains, and whether the erased person's address is one of the firm's or a client's. */
    record Excluded(List<String> domains, boolean personIsExcluded) {}

    public Outcome scan(UUID tenant, Fingerprints fp) {
        return scan(tenant, fp, () -> { });
    }

    /** {@code betweenPlanAndExecute} runs after every message is planned and before any is changed (tests). */
    Outcome scan(UUID tenant, Fingerprints fp, Runnable betweenPlanAndExecute) {
        if (fp == null || !fp.present()) return new Outcome(0, 0, 0);
        if (fingerprinter == null || !fingerprinter.kid().equals(fp.kid())) {
            log.warn("candidate.erased fingerprints use key {} but this service has {}; mail not scanned",
                    fp.kid(), fingerprinter == null ? "none" : fingerprinter.kid());
            return new Outcome(0, 0, 0);
        }
        Excluded ex = excluded(tenant, fp);
        List<Plan> plans = new ArrayList<>();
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
                Plan p = plan(tenant, fp, ex, r);
                if (p != null) plans.add(p);
            }
            if (rows.size() < PAGE) break;
        }
        betweenPlanAndExecute.run();
        long deletes = plans.stream().filter(p -> p.kind() == Kind.DELETE).count();
        boolean bulk = deletes > MAX_DELETES;
        if (bulk) log.warn("erasure would delete {} messages in tenant {}; redacted and flagged for review instead", deletes, tenant);
        int deleted = 0;
        int redacted = 0;
        int flagged = 0;
        Set<UUID> threads = new LinkedHashSet<>();
        for (Plan p : plans) {
            Kind kind = p.kind() == Kind.DELETE && bulk ? Kind.REDACT : p.kind();
            String reason = p.kind() == Kind.DELETE && bulk ? BULK_DELETE : p.reason();
            switch (kind) {
                case DELETE -> {
                    dropProposals(tenant, p.id());
                    jdbc.update("DELETE FROM mail_messages WHERE tenant_id = :t AND id = :id",
                            new MapSqlParameterSource("t", tenant).addValue("id", p.id()));
                    deleted++;
                }
                case REDACT -> {
                    if (!redactRow(tenant, fp, ex, p.id(), reason)) continue;
                    dropProposals(tenant, p.id());
                    if (p.outbound()) cancelSend(tenant, p.id());
                    if (p.threadId() != null) threads.add(p.threadId());
                    redacted++;
                    if (reason != null) flagged++;
                }
                case FLAG -> {
                    flag(tenant, p.id(), reason);
                    flagged++;
                }
            }
        }
        for (UUID thread : threads) redactThread(tenant, fp, ex, thread);
        return new Outcome(deleted, redacted, flagged);
    }

    /** First pass: what the whole message holds, across every field and attachment name. */
    private Plan plan(UUID tenant, Fingerprints fp, Excluded ex, Map<String, Object> r) {
        UUID id = (UUID) r.get("id");
        List<Found> all = new ArrayList<>();
        for (String k : FIELDS) all.add(find(tenant, (String) r.get(k), fp, ex));
        for (Map<String, Object> a : attachments((String) r.get("attachments"))) {
            all.add(find(tenant, String.valueOf(a.getOrDefault("filename", "")), fp, ex));
        }
        boolean email = all.stream().anyMatch(Found::email);
        boolean excludedMatch = all.stream().anyMatch(Found::excluded);
        boolean strong = all.stream().anyMatch(f -> !f.strongNames().isEmpty());
        boolean weak = all.stream().anyMatch(Found::weakName);
        UUID thread = (UUID) r.get("thread_id");
        boolean outbound = "OUTBOUND".equals(r.get("direction"));
        if (excludedMatch) log.warn("erasure: an address that matched is the firm's or a client's in tenant {}; message {} flagged", tenant, id);
        if (email) {
            boolean unmatched = r.get("submittal_id") == null && thread == null && !"CALL".equals(r.get("route"));
            String reason = excludedMatch ? EXCLUDED_ADDRESS : weak ? WEAK_NAME : null;
            return new Plan(id, unmatched ? Kind.DELETE : Kind.REDACT, thread, outbound, reason);
        }
        if (excludedMatch) return new Plan(id, Kind.FLAG, thread, outbound, EXCLUDED_ADDRESS);
        if (strong) return new Plan(id, Kind.REDACT, thread, outbound, NAME_ONLY);
        if (weak) return new Plan(id, Kind.FLAG, thread, outbound, WEAK_NAME);
        return null;
    }

    /**
     * Second pass: the row is read again under a lock, so spans are worked out on what it holds now,
     * and each field and file name is redacted for the address and any strong name. False when the
     * row is gone.
     */
    private boolean redactRow(UUID tenant, Fingerprints fp, Excluded ex, UUID id, String reason) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                """
                SELECT id, from_address, from_name, to_addresses, subject, body_text, attachments::text AS attachments
                  FROM mail_messages WHERE tenant_id = :t AND id = :id FOR UPDATE
                """, new MapSqlParameterSource("t", tenant).addValue("id", id));
        if (rows.isEmpty()) return false;
        Map<String, Object> r = rows.get(0);
        MapSqlParameterSource p = new MapSqlParameterSource("t", tenant).addValue("id", id);
        boolean any = false;
        for (String k : FIELDS) {
            String v = (String) r.get(k);
            Found f = find(tenant, v, fp, ex);
            if ("from_address".equals(k)) {
                any |= f.email();
                p.addValue(k, f.email() ? null : v);
            } else {
                List<Span> spans = new ArrayList<>(f.emails());
                spans.addAll(f.strongNames());
                any |= !spans.isEmpty();
                p.addValue(k, spans.isEmpty() ? v : redact(v, spans));
            }
        }
        List<Map<String, Object>> attachments = attachments((String) r.get("attachments"));
        for (Map<String, Object> a : attachments) {
            String name = String.valueOf(a.getOrDefault("filename", ""));
            Found f = find(tenant, name, fp, ex);
            List<Span> spans = new ArrayList<>(f.emails());
            spans.addAll(f.strongNames());
            if (!spans.isEmpty()) {
                any = true;
                a.put("filename", redact(name, spans));
            }
        }
        // It changed since it was planned and no longer names the person: nothing to do.
        if (!any) return false;
        p.addValue("att", r.get("attachments") == null ? null : write(attachments));
        p.addValue("flag", reason != null).addValue("reason", reason);
        jdbc.update(
                """
                UPDATE mail_messages SET from_address = :from_address, from_name = :from_name,
                       to_addresses = :to_addresses, subject = :subject, body_text = :body_text,
                       attachments = CAST(:att AS jsonb), proposal_span = NULL,
                       erasure_review = erasure_review OR :flag,
                       erasure_review_reason = CASE WHEN :flag THEN :reason ELSE erasure_review_reason END
                 WHERE tenant_id = :t AND id = :id
                """, p);
        return true;
    }

    /** The thread's own subject and contact name, once one of its messages was redacted. */
    private void redactThread(UUID tenant, Fingerprints fp, Excluded ex, UUID thread) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT subject, client_name FROM mail_threads WHERE tenant_id = :t AND id = :id",
                new MapSqlParameterSource("t", tenant).addValue("id", thread));
        if (rows.isEmpty()) return;
        String subject = (String) rows.get(0).get("subject");
        String name = (String) rows.get(0).get("client_name");
        jdbc.update("UPDATE mail_threads SET subject = :s, client_name = :n WHERE tenant_id = :t AND id = :id",
                new MapSqlParameterSource("t", tenant).addValue("id", thread)
                        .addValue("s", redactAll(tenant, subject, fp, ex)).addValue("n", redactAll(tenant, name, fp, ex)));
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

    private String redactAll(UUID tenant, String text, Fingerprints fp, Excluded ex) {
        Found f = find(tenant, text, fp, ex);
        List<Span> spans = new ArrayList<>(f.emails());
        spans.addAll(f.strongNames());
        return spans.isEmpty() ? text : redact(text, spans);
    }

    private void flag(UUID tenant, UUID id, String reason) {
        jdbc.update("UPDATE mail_messages SET erasure_review = true, erasure_review_reason = :r WHERE tenant_id = :t AND id = :id",
                new MapSqlParameterSource("t", tenant).addValue("id", id).addValue("r", reason));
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
                "SELECT domain, reply_subdomain FROM agency_mail_domains"
                        + " WHERE tenant_id = :t AND (status = 'VERIFIED' OR verified_at IS NOT NULL)", t)) {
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
        if (text == null || text.isEmpty()) return new Found(List.of(), false, List.of(), false);
        List<Span> emails = new ArrayList<>();
        boolean excluded = false;
        if (fp.email() != null) {
            for (List<Span> variants : addressCandidates(text)) {
                for (Span v : variants) {
                    String a = text.substring(v.start(), v.end());
                    if (!fp.email().equals(fingerprinter.email(tenant, a))) continue;
                    if (ex.personIsExcluded() || ex.domains().stream().anyMatch(d -> DomainNames.onDomain(a, d))) excluded = true;
                    else emails.add(v);
                    break;
                }
            }
        }
        List<Span> names = new ArrayList<>();
        if (fp.name() != null || fp.firstLast() != null) {
            List<NameFold.Token> tokens = NameFold.tokens(text);
            List<String> words = tokens.stream().map(NameFold.Token::word).toList();
            int n = fp.nameWords();
            for (int i = 0; i < tokens.size(); i++) {
                if (fp.name() != null && n > 0 && i + n <= tokens.size()
                        && fp.name().equals(fingerprinter.words(tenant, words.subList(i, i + n)))) {
                    names.add(new Span(tokens.get(i).start(), tokens.get(i + n - 1).end()));
                }
                if (fp.firstLast() != null) {
                    for (int j = i + 1; j <= Math.min(i + 1 + MAX_MIDDLE_NAMES, tokens.size() - 1); j++) {
                        if (fp.firstLast().equals(fingerprinter.firstLast(tenant, words.get(i), words.get(j)))) {
                            names.add(new Span(tokens.get(i).start(), tokens.get(j).end()));
                        }
                    }
                }
            }
        }
        boolean strong = !fp.nameWeak() && fp.nameWords() >= 2;
        return new Found(emails, excluded, strong ? names : List.of(), !strong && !names.isEmpty());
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
