package com.jobocate.application.application;

import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import com.jobocate.application.infrastructure.persistence.SubmittalEntity.PassReason;
import com.jobocate.application.infrastructure.persistence.SubmittalEntity.SubmittalStatus;
import com.jobocate.application.infrastructure.persistence.SubmittalJpaRepository;
import com.jobocate.platform.tenant.TenantContext;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * IATS-239: client shortlist links. A recruiter shares the people submitted for one order with
 * the client's hiring contact through a private link; the contact answers Interview or Pass for
 * each, or asks for more info, which lands on the submittal as a client reply. When the client goes quiet, the recruiter
 * sees it. The tenant on the client side always comes from the link row found by the token hash.
 */
@Service
public class ShortlistService {

    static final int MAX_ITEMS = 25;
    static final int DEFAULT_DAYS = 14;
    static final int MAX_DAYS = 30;
    /** No answer for this long on a shortlist with people still waiting: the recruiter should chase. */
    static final Duration QUIET_AFTER = Duration.ofDays(3);

    /** Submittals a client can answer: sent to them and still open. */
    static final Set<SubmittalStatus> ANSWERABLE =
            Set.of(SubmittalStatus.CLIENT_REVIEWING, SubmittalStatus.INTERVIEW, SubmittalStatus.OFFER);

    public enum Decision { INTERVIEW, PASS, MORE_INFO }

    /** Leaves room in the submittal's note for who answered, so nothing they type is cut. */
    static final int MAX_CLIENT_NOTE = 200;
    static final int MAX_SUMMARY = 500;
    /** How a client's question starts in the submittal's note; the recruiter app looks for it. */
    static final String ASKED = "Needs more info";

    /**
     * An answer can be changed for 30 minutes, so a mis-tap is not final, unless someone at the firm
     * or a sync has acted on it: touched the submittal, moved the application on, or submitted them again.
     */
    private static final String CAN_ANSWER =
            """
            (s.status = 'CLIENT_REVIEWING'
             OR (s.status IN ('INTERVIEW', 'CLIENT_PASSED')
                 AND s.answered_by_link_id = :l
                 AND s.last_client_activity_at > now() - interval '30 minutes'
                 AND EXISTS (SELECT 1 FROM applications a
                              WHERE a.tenant_id = s.tenant_id AND a.id = s.application_id
                                AND a.status IN ('APPLIED', 'SCREENING', 'SHORTLISTED'))
                 AND NOT EXISTS (SELECT 1 FROM submittals o
                                  WHERE o.tenant_id = s.tenant_id AND o.application_id = s.application_id
                                    AND o.id <> s.id
                                    AND o.status IN ('AWAITING_APPROVAL', 'CLIENT_REVIEWING', 'INTERVIEW', 'OFFER'))))
            """;

    private final NamedParameterJdbcTemplate jdbc;
    private final SubmittalService submittals;
    private final SubmittalJpaRepository submittalRows;

    public ShortlistService(
            NamedParameterJdbcTemplate jdbc, SubmittalService submittals, SubmittalJpaRepository submittalRows) {
        this.jdbc = jdbc;
        this.submittals = submittals;
        this.submittalRows = submittalRows;
    }

    public record Item(UUID submittalId, String displayName, String summary) {}

    public record CreateCommand(UUID jobId, UUID clientId, String contactName, List<Item> items, Integer days) {}

    public record Created(UUID id, String token, Instant expiresAt) {}

    public record LinkSummary(
            UUID id, UUID jobId, UUID clientId, String contactName, Instant createdAt, Instant expiresAt,
            boolean open, Instant firstViewedAt, Instant lastResponseAt, int people, int waiting, boolean quiet) {}

    public record ClientItem(UUID submittalId, String name, String summary, String status, boolean canAnswer) {}

    public record ClientView(String contactName, UUID jobId, Instant expiresAt, boolean open, List<ClientItem> people) {}

    // ---- Recruiter side ----

    @Transactional
    public Created create(CreateCommand cmd, UUID actorUserId) {
        UUID tenant = TenantContext.requireTenant();
        if (cmd.jobId() == null || cmd.clientId() == null) throw invalid("jobId and clientId are required");
        String contact = trim(cmd.contactName());
        if (contact == null || contact.length() > 120) throw invalid("Give the client contact's name (at most 120 characters)");
        List<Item> items = cmd.items() == null ? List.of() : cmd.items();
        if (items.isEmpty() || items.size() > MAX_ITEMS) throw invalid("Share between 1 and " + MAX_ITEMS + " people");
        int days = cmd.days() == null ? DEFAULT_DAYS : cmd.days();
        if (days < 1 || days > MAX_DAYS) throw invalid("A link can stay open between 1 and " + MAX_DAYS + " days");

        Set<UUID> seen = new HashSet<>();
        for (Item it : items) {
            if (it.submittalId() == null || !seen.add(it.submittalId())) throw invalid("Each person can be shared once");
            String name = trim(it.displayName());
            if (name == null || name.length() > 160) throw invalid("Each person needs a name to show (at most 160 characters)");
            if (it.summary() != null && it.summary().length() > MAX_SUMMARY) throw invalid("A summary can be at most " + MAX_SUMMARY + " characters");
        }
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT id, status FROM submittals WHERE tenant_id = :t AND job_id = :j AND client_id = :c AND id IN (:ids)",
                new MapSqlParameterSource("t", tenant).addValue("j", cmd.jobId()).addValue("c", cmd.clientId())
                        .addValue("ids", seen));
        if (rows.size() != seen.size()) throw invalid("Every person shared must be submitted to this client for this order");
        for (Map<String, Object> r : rows) {
            if (!ANSWERABLE.contains(SubmittalStatus.valueOf((String) r.get("status")))) {
                throw invalid("Only people already sent to the client and still open can be shared");
            }
        }

        UUID id = UUID.randomUUID();
        String token = InterviewBookingService.newToken();
        Instant expires = Instant.now().plus(Duration.ofDays(days));
        jdbc.update(
                """
                INSERT INTO client_shortlist_links (id, tenant_id, job_id, client_id, contact_name, token_hash, expires_at, created_by_user_id)
                VALUES (:id, :t, :j, :c, :n, :h, :e, :u)
                """,
                new MapSqlParameterSource("id", id).addValue("t", tenant).addValue("j", cmd.jobId())
                        .addValue("c", cmd.clientId()).addValue("n", contact)
                        .addValue("h", InterviewBookingService.hash(token)).addValue("e", Timestamp.from(expires))
                        .addValue("u", actorUserId));
        int pos = 0;
        for (Item it : items) {
            jdbc.update(
                    """
                    INSERT INTO client_shortlist_items (link_id, submittal_id, tenant_id, position, display_name, summary)
                    VALUES (:l, :s, :t, :p, :n, :sum)
                    """,
                    new MapSqlParameterSource("l", id).addValue("s", it.submittalId()).addValue("t", tenant)
                            .addValue("p", pos++).addValue("n", trim(it.displayName())).addValue("sum", trim(it.summary())));
        }
        return new Created(id, token, expires);
    }

    @Transactional(readOnly = true)
    public List<LinkSummary> list(UUID jobId) {
        UUID tenant = TenantContext.requireTenant();
        Instant now = Instant.now();
        return jdbc.query(
                """
                SELECT l.id, l.job_id, l.client_id, l.contact_name, l.created_at, l.expires_at, l.revoked_at,
                       l.first_viewed_at, l.last_response_at,
                       count(i.submittal_id) AS people,
                       count(i.submittal_id) FILTER (WHERE s.status = 'CLIENT_REVIEWING') AS waiting
                  FROM client_shortlist_links l
                  JOIN client_shortlist_items i ON i.link_id = l.id
                  JOIN submittals s ON s.id = i.submittal_id AND s.tenant_id = l.tenant_id
                 WHERE l.tenant_id = :t AND (CAST(:j AS uuid) IS NULL OR l.job_id = :j)
                 GROUP BY l.id
                 ORDER BY l.created_at DESC
                 LIMIT 200
                """,
                new MapSqlParameterSource("t", tenant).addValue("j", jobId),
                (rs, n) -> {
                    Instant created = rs.getTimestamp("created_at").toInstant();
                    Instant expires = rs.getTimestamp("expires_at").toInstant();
                    boolean open = rs.getTimestamp("revoked_at") == null && expires.isAfter(now);
                    Instant lastResponse = instant(rs.getTimestamp("last_response_at"));
                    int waiting = rs.getInt("waiting");
                    Instant since = lastResponse == null ? created : lastResponse;
                    return new LinkSummary(
                            rs.getObject("id", UUID.class), rs.getObject("job_id", UUID.class),
                            rs.getObject("client_id", UUID.class), rs.getString("contact_name"), created, expires,
                            open, instant(rs.getTimestamp("first_viewed_at")), lastResponse, rs.getInt("people"),
                            waiting, open && waiting > 0 && since.plus(QUIET_AFTER).isBefore(now));
                });
    }

    @Transactional
    public void revoke(UUID id) {
        UUID tenant = TenantContext.requireTenant();
        int n = jdbc.update(
                "UPDATE client_shortlist_links SET revoked_at = coalesce(revoked_at, now()) WHERE tenant_id = :t AND id = :id",
                new MapSqlParameterSource("t", tenant).addValue("id", id));
        if (n == 0) throw notFound();
    }

    /** Answers a client's question on the links they already hold, under what they have read so far. */
    @Transactional
    public void answer(UUID submittalId, String answer, UUID actorUserId) {
        UUID tenant = TenantContext.requireTenant();
        String text = trim(answer);
        if (submittalId == null || text == null) throw invalid("Write the answer for the client");
        MapSqlParameterSource p = new MapSqlParameterSource("t", tenant).addValue("s", submittalId).addValue("a", text);
        String open =
                """
                 FROM client_shortlist_links l
                WHERE l.id = i.link_id AND l.tenant_id = :t AND i.tenant_id = :t AND i.submittal_id = :s
                  AND l.revoked_at IS NULL AND l.expires_at > now()
                """;
        Integer longest = jdbc.queryForObject(
                "SELECT max(length(coalesce(i.summary || E'\\n', ''))) FROM client_shortlist_items i WHERE EXISTS (SELECT 1" + open + ")",
                p, Integer.class);
        if (longest == null) {
            throw new ApplicationException(ApplicationErrorCodes.SHORTLIST_CLOSED, HttpStatus.CONFLICT,
                    "The client has no open link for this person. Make a new shortlist link with the answer in it.");
        }
        if (longest + text.length() > MAX_SUMMARY) {
            throw invalid("Keep the answer to " + Math.max(0, MAX_SUMMARY - longest) + " characters");
        }
        jdbc.update("UPDATE client_shortlist_items i SET summary = coalesce(i.summary || E'\\n', '') || :a" + open, p);
        submittals.recordClientUpdate(submittalId, null, "You answered the client's question", actorUserId);
    }

    // ---- Client side: the token is the only key; the tenant comes from the link row. ----

    @Transactional
    public ClientView lookup(String token) {
        Link link = link(token);
        jdbc.update(
                "UPDATE client_shortlist_links SET first_viewed_at = coalesce(first_viewed_at, now()), last_viewed_at = now() WHERE id = :id",
                new MapSqlParameterSource("id", link.id()));
        return view(link);
    }

    @Transactional
    public ClientView respond(
            String token, UUID submittalId, Decision decision, PassReason reason, String note) {
        Link link = link(token);
        if (!link.open()) throw closed();
        if (decision == null) throw invalid("Choose Interview, Pass or Need more info");
        String text = trim(note);
        if (text != null && text.length() > MAX_CLIENT_NOTE) {
            throw invalid("A note can be at most " + MAX_CLIENT_NOTE + " characters");
        }
        if (decision == Decision.MORE_INFO && text == null) throw invalid("Write what you need to know");
        if (reason != null && decision != Decision.PASS) throw invalid("A reason goes only with a pass");
        // The client is never held up for words, but "fit" without any gives nothing to act on.
        boolean onlyFit = reason == PassReason.FIT && text == null;
        Integer shared = jdbc.queryForObject(
                "SELECT count(*) FROM client_shortlist_items WHERE link_id = :l AND submittal_id = :s",
                new MapSqlParameterSource("l", link.id()).addValue("s", submittalId), Integer.class);
        if (shared == null || shared == 0) throw notFound();
        // Without this a client holding an old link could move an offer back to interview, or pass
        // after an offer. See CAN_ANSWER.
        Boolean canAnswer = jdbc.queryForObject(
                "SELECT " + CAN_ANSWER + " FROM submittals s WHERE s.tenant_id = :t AND s.id = :s",
                new MapSqlParameterSource("t", link.tenantId()).addValue("s", submittalId).addValue("l", link.id()),
                Boolean.class);
        if (!Boolean.TRUE.equals(canAnswer)) {
            throw new ApplicationException(ApplicationErrorCodes.SUBMITTAL_INVALID_STATE, HttpStatus.CONFLICT,
                    "This candidate has already been answered");
        }
        UUID previous = TenantContext.currentTenantOrNull();
        try {
            TenantContext.setCurrentTenant(link.tenantId());
            String said = switch (decision) {
                case INTERVIEW -> "Wants to interview";
                case PASS -> onlyFit ? "Passed on fit, without saying what" : "Passed";
                case MORE_INFO -> ASKED;
            } + " (via shortlist link, ";
            String after = ")" + (text == null ? "" : ": " + text);
            // A very long contact name is shortened before anything the client typed.
            int room = SubmittalService.MAX_NOTE - said.length() - after.length();
            String who = link.contactName();
            submittals.recordLinkAnswer(
                    submittalId,
                    link.id(),
                    switch (decision) {
                        case INTERVIEW -> SubmittalStatus.INTERVIEW;
                        case PASS -> SubmittalStatus.CLIENT_PASSED;
                        case MORE_INFO -> SubmittalStatus.CLIENT_REVIEWING;
                    },
                    onlyFit ? PassReason.NOT_SAID : reason,
                    said + (who.length() > room ? who.substring(0, room) : who) + after);
            // The view below reads with SQL, so the client's answer must be written first.
            submittalRows.flush();
        } finally {
            if (previous == null) TenantContext.clear();
            else TenantContext.setCurrentTenant(previous);
        }
        jdbc.update("UPDATE client_shortlist_links SET last_response_at = now() WHERE id = :id",
                new MapSqlParameterSource("id", link.id()));
        return view(link);
    }

    private record Link(UUID id, UUID tenantId, UUID jobId, String contactName, Instant expiresAt, boolean open) {}

    private Link link(String token) {
        if (token == null || token.isBlank() || token.length() > 100) throw notFound();
        List<Link> found = jdbc.query(
                "SELECT id, tenant_id, job_id, contact_name, expires_at, revoked_at FROM client_shortlist_links WHERE token_hash = :h",
                new MapSqlParameterSource("h", InterviewBookingService.hash(token.trim())),
                (rs, n) -> {
                    Instant expires = rs.getTimestamp("expires_at").toInstant();
                    return new Link(rs.getObject("id", UUID.class), rs.getObject("tenant_id", UUID.class),
                            rs.getObject("job_id", UUID.class), rs.getString("contact_name"), expires,
                            rs.getTimestamp("revoked_at") == null && expires.isAfter(Instant.now()));
                });
        if (found.isEmpty()) throw notFound();
        return found.get(0);
    }

    private ClientView view(Link link) {
        List<ClientItem> people = new ArrayList<>(jdbc.query(
                """
                SELECT i.submittal_id, i.display_name, i.summary, s.status, s.latest_note, %s AS can_answer
                  FROM client_shortlist_items i
                  JOIN submittals s ON s.id = i.submittal_id AND s.tenant_id = i.tenant_id
                 WHERE i.link_id = :l
                 ORDER BY i.position
                """.formatted(CAN_ANSWER),
                new MapSqlParameterSource("l", link.id()),
                (rs, n) -> {
                    SubmittalStatus st = SubmittalStatus.valueOf(rs.getString("status"));
                    return new ClientItem(rs.getObject("submittal_id", UUID.class), rs.getString("display_name"),
                            rs.getString("summary"), clientStatus(st, rs.getString("latest_note")),
                            link.open() && rs.getBoolean("can_answer"));
                }));
        return new ClientView(link.contactName(), link.jobId(), link.expiresAt(), link.open(), people);
    }

    /** What the client may see of a submittal's state: never the firm's internal notes. */
    static String clientStatus(SubmittalStatus s, String latestNote) {
        return switch (s) {
            case CLIENT_REVIEWING -> latestNote != null && latestNote.startsWith(ASKED) ? "ASKED" : "WAITING";
            case INTERVIEW, OFFER -> "INTERVIEW";
            case CLIENT_PASSED -> "PASSED";
            default -> "WITHDRAWN";
        };
    }

    private static Instant instant(Timestamp t) {
        return t == null ? null : t.toInstant();
    }

    private static String trim(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private static ApplicationException notFound() {
        return new ApplicationException(ApplicationErrorCodes.SHORTLIST_NOT_FOUND, HttpStatus.NOT_FOUND, "This link is not valid");
    }

    private static ApplicationException closed() {
        return new ApplicationException(ApplicationErrorCodes.SHORTLIST_CLOSED, HttpStatus.CONFLICT,
                "This link is closed. Contact the recruiter.");
    }

    private static ApplicationException invalid(String message) {
        return new ApplicationException(ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, message);
    }
}
