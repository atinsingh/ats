package com.jobocate.application.application;

import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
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
 * each, which lands on the submittal as a client reply. When the client goes quiet, the recruiter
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

    public enum Decision { INTERVIEW, PASS }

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
            if (it.summary() != null && it.summary().length() > 500) throw invalid("A summary can be at most 500 characters");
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
    public ClientView respond(String token, UUID submittalId, Decision decision, String note) {
        Link link = link(token);
        if (!link.open()) throw closed();
        if (decision == null) throw invalid("Choose Interview or Pass");
        String text = trim(note);
        if (text != null && text.length() > 1000) throw invalid("A note can be at most 1000 characters");
        Integer shared = jdbc.queryForObject(
                "SELECT count(*) FROM client_shortlist_items WHERE link_id = :l AND submittal_id = :s",
                new MapSqlParameterSource("l", link.id()).addValue("s", submittalId), Integer.class);
        if (shared == null || shared == 0) throw notFound();
        // The link only answers a submittal the client is still reviewing. Without this a client
        // holding an old link could move an offer back to interview, or pass after an offer.
        String current = jdbc.queryForObject(
                "SELECT status FROM submittals WHERE tenant_id = :t AND id = :s",
                new MapSqlParameterSource("t", link.tenantId()).addValue("s", submittalId), String.class);
        if (!SubmittalStatus.CLIENT_REVIEWING.name().equals(current)) {
            throw new ApplicationException(ApplicationErrorCodes.SUBMITTAL_INVALID_STATE, HttpStatus.CONFLICT,
                    "This candidate has already been answered");
        }
        UUID previous = TenantContext.currentTenantOrNull();
        try {
            TenantContext.setCurrentTenant(link.tenantId());
            String said = (decision == Decision.INTERVIEW ? "Wants to interview" : "Passed")
                    + " (via shortlist link, " + link.contactName() + ")" + (text == null ? "" : ": " + text);
            submittals.recordClientUpdate(
                    submittalId,
                    decision == Decision.INTERVIEW ? SubmittalStatus.INTERVIEW : SubmittalStatus.CLIENT_PASSED,
                    said.length() > SubmittalService.MAX_NOTE ? said.substring(0, SubmittalService.MAX_NOTE) : said,
                    null);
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
                SELECT i.submittal_id, i.display_name, i.summary, s.status
                  FROM client_shortlist_items i
                  JOIN submittals s ON s.id = i.submittal_id AND s.tenant_id = i.tenant_id
                 WHERE i.link_id = :l
                 ORDER BY i.position
                """,
                new MapSqlParameterSource("l", link.id()),
                (rs, n) -> {
                    SubmittalStatus st = SubmittalStatus.valueOf(rs.getString("status"));
                    return new ClientItem(rs.getObject("submittal_id", UUID.class), rs.getString("display_name"),
                            rs.getString("summary"), clientStatus(st),
                            link.open() && st == SubmittalStatus.CLIENT_REVIEWING);
                }));
        return new ClientView(link.contactName(), link.jobId(), link.expiresAt(), link.open(), people);
    }

    /** What the client may see of a submittal's state: never the firm's internal notes. */
    static String clientStatus(SubmittalStatus s) {
        return switch (s) {
            case CLIENT_REVIEWING -> "WAITING";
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
