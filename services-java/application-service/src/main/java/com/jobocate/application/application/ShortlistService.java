package com.jobocate.application.application;

import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import com.jobocate.application.infrastructure.persistence.SubmittalEntity.PassReason;
import com.jobocate.application.infrastructure.persistence.SubmittalEntity.SubmittalStatus;
import com.jobocate.application.infrastructure.persistence.SubmittalJpaRepository;
import com.jobocate.platform.tenant.TenantContext;
import com.jobocate.application.application.ClientSettings.NameDisplay;
import com.jobocate.application.infrastructure.persistence.SubmittalEntity;
import java.sql.Array;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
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
 *
 * <p>IATS-271: a client-ready pack. The link keeps the firm's name, a reply-by date and how the
 * client wants names shown (read from job-service, never taken from the request). An interview
 * answer keeps the client's times and makes a "Book the interview" step; any decision drafts one
 * candidate update for a person to review. Nothing here sends anything to anyone.
 */
@Service
public class ShortlistService {

    static final int MAX_ITEMS = 25;
    static final int DEFAULT_DAYS = 14;
    static final int MAX_DAYS = 30;
    /** Weekdays a client is given to answer, unless the recruiter picks a date. */
    static final int REPLY_BUSINESS_DAYS = 2;
    /** The client's interview times, as many characters as a submittal note. */
    static final int MAX_AVAILABILITY = 280;
    static final int RESPONSIVENESS_DAYS = 90;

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
     * or a sync has acted on it: touched the submittal, moved the application on, submitted them again,
     * or finished the "Book the interview" step the answer made (IATS-271).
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
                                    AND o.status IN ('AWAITING_APPROVAL', 'CLIENT_REVIEWING', 'INTERVIEW', 'OFFER'))
                 AND NOT EXISTS (SELECT 1 FROM next_steps n
                                  WHERE n.tenant_id = s.tenant_id AND n.source_key = 'shortlist-interview:' || s.id
                                    AND n.done_at IS NOT NULL)))
            """;

    private final NamedParameterJdbcTemplate jdbc;
    private final SubmittalService submittals;
    private final SubmittalJpaRepository submittalRows;
    private final ClientSettings clientSettings;
    private final NextStepService steps;
    private final CandidateUpdateService candidateUpdates;
    private final CandidateNames candidateNames;
    private final FirmNames firmNames;
    private final SubmittalDecisions decisions;
    private final ReplyHolds holds;

    public ShortlistService(
            NamedParameterJdbcTemplate jdbc,
            SubmittalService submittals,
            SubmittalJpaRepository submittalRows,
            ClientSettings clientSettings,
            NextStepService steps,
            CandidateUpdateService candidateUpdates,
            CandidateNames candidateNames,
            FirmNames firmNames,
            SubmittalDecisions decisions,
            ReplyHolds holds) {
        this.jdbc = jdbc;
        this.submittals = submittals;
        this.submittalRows = submittalRows;
        this.clientSettings = clientSettings;
        this.steps = steps;
        this.candidateUpdates = candidateUpdates;
        this.candidateNames = candidateNames;
        this.firmNames = firmNames;
        this.decisions = decisions;
        this.holds = holds;
    }

    public record Item(UUID submittalId, String displayName, String summary) {}

    /**
     * {@code nameDisplay} can only make names stricter than the client's own setting in job-service.
     * {@code replyByZone} is the IANA time zone the recruiter chose the date in, for showing it. The
     * firm's name is never taken from the request: it is read for the tenant (see {@link FirmNames}).
     */
    public record CreateCommand(
            UUID jobId, UUID clientId, String contactName, List<Item> items, Integer days,
            Instant replyBy, String replyByZone, NameDisplay nameDisplay) {

        public CreateCommand(UUID jobId, UUID clientId, String contactName, List<Item> items, Integer days) {
            this(jobId, clientId, contactName, items, days, null, null, null);
        }
    }

    public record Created(UUID id, String token, Instant expiresAt, Instant replyBy) {}

    /** {@code waitingNames} are as the client sees them, for a reminder written to the client. */
    public record LinkSummary(
            UUID id, UUID jobId, UUID clientId, String contactName, Instant createdAt, Instant expiresAt,
            boolean open, Instant firstViewedAt, Instant lastResponseAt, int people, int waiting, boolean quiet,
            Instant replyBy, String replyByZone, Instant lastRemindedAt, NameDisplay nameDisplay,
            List<String> waitingNames, List<UUID> waitingSubmittalIds,
            /** IATS-273: a reply, call or decision is waiting on someone on this link: no chase or reminder. */
            boolean replyWaiting) {}

    public record ClientItem(UUID submittalId, String name, String summary, String status, boolean canAnswer) {}

    public record ClientView(
            String contactName, UUID jobId, Instant expiresAt, boolean open, List<ClientItem> people,
            String firmName, Instant replyBy, String replyByZone) {}

    /** Over the last {@code windowDays}; the median is null until a link has been answered. */
    public record Responsiveness(
            int windowDays, int links, int answered, Double medianHoursToFirstAnswer, int answeredLate,
            int unansweredLate) {}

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
        String zone = trim(cmd.replyByZone());
        // Only IANA region ids, which every browser and the portal can read. An offset form or a
        // SystemV id would be stored and then break every page that shows the date.
        if (zone != null && !isRegionZone(zone)) {
            throw invalid("Choose the reply-by time zone as a region, for example America/Toronto");
        }
        Instant now = Instant.now();
        Instant expires = now.plus(Duration.ofDays(days));
        Instant replyBy = cmd.replyBy();
        if (replyBy == null) {
            replyBy = defaultReplyBy(now);
            if (replyBy.isAfter(expires)) replyBy = expires;
        } else if (!replyBy.isAfter(now)) {
            throw invalid("Choose a reply-by date that has not passed");
        } else if (replyBy.isAfter(expires)) {
            throw invalid("Choose a reply-by date before the link closes, " + days + (days == 1 ? " day" : " days") + " from now");
        }

        Set<UUID> seen = new HashSet<>();
        for (Item it : items) {
            if (it.submittalId() == null || !seen.add(it.submittalId())) throw invalid("Each person can be shared once");
            String name = trim(it.displayName());
            if (name == null || name.length() > 160) throw invalid("Each person needs a name to show (at most 160 characters)");
            if (it.summary() != null && it.summary().length() > MAX_SUMMARY) throw invalid("A summary can be at most " + MAX_SUMMARY + " characters");
            // The name too, and both together: a number split across the two is still a number.
            if (hasContactDetails(name) || hasContactDetails(it.summary())
                    || hasContactDetails(name + "\n" + (it.summary() == null ? "" : it.summary()))) {
                throw contactDetails();
            }
        }
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT id, status, candidate_profile_id FROM submittals WHERE tenant_id = :t AND job_id = :j AND client_id = :c AND id IN (:ids)",
                new MapSqlParameterSource("t", tenant).addValue("j", cmd.jobId()).addValue("c", cmd.clientId())
                        .addValue("ids", seen));
        if (rows.size() != seen.size()) throw invalid("Every person shared must be submitted to this client for this order");
        for (Map<String, Object> r : rows) {
            if (!ANSWERABLE.contains(SubmittalStatus.valueOf((String) r.get("status")))) {
                throw invalid("Only people already sent to the client and still open can be shared");
            }
        }
        // The firm's own name for this tenant, from ats-core-service. Fails closed, as below.
        String firm = firmNames.displayName(tenant);
        // The client's own choice, from job-service for this tenant. Fails closed: no answer, no link.
        NameDisplay display = clientSettings.candidateNameDisplay(tenant, cmd.clientId());
        if (cmd.nameDisplay() == NameDisplay.INITIALS) display = NameDisplay.INITIALS;
        // Initials only: what is stored and shown comes from the name on record in candidate-service,
        // never the name the browser sent. A name that cannot be masked reliably stops the link.
        Map<UUID, String> shown = new java.util.HashMap<>();
        Map<UUID, String> summaries = new java.util.HashMap<>();
        Map<UUID, String> typed = new java.util.HashMap<>();
        for (Item it : items) {
            shown.put(it.submittalId(), trim(it.displayName()));
            summaries.put(it.submittalId(), trim(it.summary()));
        }
        if (display == NameDisplay.INITIALS) {
            for (Map<String, Object> r : rows) {
                UUID sid = (UUID) r.get("id");
                String real = candidateNames.fullName(tenant, (UUID) r.get("candidate_profile_id"));
                NameMask.check(List.of(real));
                // Kept server-side so a later answer is masked against the same names (see answer).
                typed.put(sid, shown.get(sid));
                String masked = NameMask.mask(summaries.get(sid), NameMask.names(real, typed.get(sid)));
                if (masked != null && masked.length() > MAX_SUMMARY) {
                    throw invalid("A summary can be at most " + MAX_SUMMARY + " characters with initials in place of the name");
                }
                shown.put(sid, NameMask.initials(real));
                summaries.put(sid, masked);
            }
        }

        UUID id = UUID.randomUUID();
        String token = InterviewBookingService.newToken();
        jdbc.update(
                """
                INSERT INTO client_shortlist_links (id, tenant_id, job_id, client_id, contact_name, token_hash, expires_at,
                                                    created_by_user_id, reply_by, reply_by_zone, firm_name, name_display)
                VALUES (:id, :t, :j, :c, :n, :h, :e, :u, :r, :z, :f, :d)
                """,
                new MapSqlParameterSource("id", id).addValue("t", tenant).addValue("j", cmd.jobId())
                        .addValue("c", cmd.clientId()).addValue("n", contact)
                        .addValue("h", InterviewBookingService.hash(token)).addValue("e", Timestamp.from(expires))
                        .addValue("u", actorUserId).addValue("r", Timestamp.from(replyBy)).addValue("z", zone).addValue("f", firm)
                        .addValue("d", display.name()));
        int pos = 0;
        for (Item it : items) {
            jdbc.update(
                    """
                    INSERT INTO client_shortlist_items (link_id, submittal_id, tenant_id, position, display_name, summary, mask_name)
                    VALUES (:l, :s, :t, :p, :n, :sum, :mask)
                    """,
                    new MapSqlParameterSource("l", id).addValue("s", it.submittalId()).addValue("t", tenant)
                            .addValue("p", pos++).addValue("n", shown.get(it.submittalId()))
                            .addValue("sum", summaries.get(it.submittalId()))
                            .addValue("mask", typed.get(it.submittalId())));
        }
        return new Created(id, token, expires, replyBy);
    }

    @Transactional(readOnly = true)
    public List<LinkSummary> list(UUID jobId) {
        UUID tenant = TenantContext.requireTenant();
        Instant now = Instant.now();
        List<LinkSummary> rows = jdbc.query(
                """
                SELECT l.id, l.job_id, l.client_id, l.contact_name, l.created_at, l.expires_at, l.revoked_at,
                       l.first_viewed_at, l.last_response_at, l.reply_by, l.reply_by_zone, l.last_reminded_at, l.name_display,
                       count(i.submittal_id) AS people,
                       count(i.submittal_id) FILTER (WHERE s.status = 'CLIENT_REVIEWING') AS waiting,
                       array_agg(i.display_name ORDER BY i.position) FILTER (WHERE s.status = 'CLIENT_REVIEWING') AS waiting_names,
                       array_agg(i.submittal_id ORDER BY i.position) FILTER (WHERE s.status = 'CLIENT_REVIEWING') AS waiting_ids
                  FROM client_shortlist_links l
                  JOIN client_shortlist_items i ON i.link_id = l.id AND i.tenant_id = l.tenant_id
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
                    Instant replyBy = rs.getTimestamp("reply_by").toInstant();
                    int waiting = rs.getInt("waiting");
                    NameDisplay display = NameDisplay.valueOf(rs.getString("name_display"));
                    List<String> names = strings(rs.getArray("waiting_names")).stream()
                            .map(name -> display == NameDisplay.INITIALS ? initials(name) : name).toList();
                    List<UUID> ids = strings(rs.getArray("waiting_ids")).stream().map(UUID::fromString).toList();
                    return new LinkSummary(
                            rs.getObject("id", UUID.class), rs.getObject("job_id", UUID.class),
                            rs.getObject("client_id", UUID.class), rs.getString("contact_name"), created, expires,
                            open, instant(rs.getTimestamp("first_viewed_at")), instant(rs.getTimestamp("last_response_at")),
                            rs.getInt("people"), waiting, open && waiting > 0 && now.isAfter(replyBy),
                            replyBy, rs.getString("reply_by_zone"), instant(rs.getTimestamp("last_reminded_at")), display,
                            names, ids, false);
                });
        java.util.Set<UUID> held = holds.waiting(tenant, rows.stream().flatMap(l -> l.waitingSubmittalIds().stream()).toList());
        return rows.stream().map(l -> {
            boolean waiting = l.waitingSubmittalIds().stream().anyMatch(held::contains);
            return new LinkSummary(l.id(), l.jobId(), l.clientId(), l.contactName(), l.createdAt(), l.expiresAt(), l.open(),
                    l.firstViewedAt(), l.lastResponseAt(), l.people(), l.waiting(), l.quiet() && !waiting, l.replyBy(),
                    l.replyByZone(), l.lastRemindedAt(), l.nameDisplay(), l.waitingNames(), l.waitingSubmittalIds(), waiting);
        }).toList();
    }

    @Transactional
    public void revoke(UUID id) {
        UUID tenant = TenantContext.requireTenant();
        int n = jdbc.update(
                "UPDATE client_shortlist_links SET revoked_at = coalesce(revoked_at, now()) WHERE tenant_id = :t AND id = :id",
                new MapSqlParameterSource("t", tenant).addValue("id", id));
        if (n == 0) throw notFound();
    }

    public record ReplyBy(UUID submittalId, Instant replyBy, String replyByZone) {}

    static final int MAX_REPLY_BY_IDS = 500;

    /**
     * For each of these submittals still waiting on the client, the earliest reply-by date of an open
     * link that holds them. Asked for the submittals a page shows, so no link falls off a list.
     */
    @Transactional(readOnly = true)
    public List<ReplyBy> replyBy(List<UUID> submittalIds) {
        UUID tenant = TenantContext.requireTenant();
        if (submittalIds == null || submittalIds.isEmpty()) return List.of();
        if (submittalIds.size() > MAX_REPLY_BY_IDS) throw invalid("Ask about at most " + MAX_REPLY_BY_IDS + " submittals at a time");
        return jdbc.query(
                """
                SELECT DISTINCT ON (i.submittal_id) i.submittal_id, l.reply_by, l.reply_by_zone
                  FROM client_shortlist_items i
                  JOIN client_shortlist_links l ON l.id = i.link_id AND l.tenant_id = :t
                  JOIN submittals s ON s.id = i.submittal_id AND s.tenant_id = :t
                 WHERE i.tenant_id = :t AND i.submittal_id IN (:ids)
                   AND l.revoked_at IS NULL AND l.expires_at > now() AND s.status = 'CLIENT_REVIEWING'
                 ORDER BY i.submittal_id, l.reply_by
                """,
                new MapSqlParameterSource("t", tenant).addValue("ids", new HashSet<>(submittalIds)),
                (rs, n) -> new ReplyBy(rs.getObject("submittal_id", UUID.class), rs.getTimestamp("reply_by").toInstant(),
                        rs.getString("reply_by_zone")));
    }

    /**
     * The recruiter opened a reminder email to the client in their own mail app. Records when, so
     * the list can say so; nothing is sent from here.
     */
    @Transactional
    public void reminded(UUID id) {
        UUID tenant = TenantContext.requireTenant();
        int n = jdbc.update(
                "UPDATE client_shortlist_links SET last_reminded_at = now() WHERE tenant_id = :t AND id = :id",
                new MapSqlParameterSource("t", tenant).addValue("id", id));
        if (n == 0) throw notFound();
    }

    /**
     * How quickly a client usually answers their shortlist links: over the last 90 days, the median
     * hours from a link being made to the client's first answer, links answered after their reply-by
     * date, and links still unanswered past it. Another firm's links are never counted.
     */
    @Transactional(readOnly = true)
    public Responsiveness responsiveness(UUID clientId) {
        UUID tenant = TenantContext.requireTenant();
        return jdbc.queryForObject(
                """
                SELECT count(*) AS links,
                       count(first_response_at) AS answered,
                       percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM first_response_at - created_at) / 3600.0)
                           FILTER (WHERE first_response_at IS NOT NULL) AS median_hours,
                       count(*) FILTER (WHERE first_response_at > reply_by) AS answered_late,
                       count(*) FILTER (WHERE first_response_at IS NULL AND reply_by < now() AND revoked_at IS NULL) AS unanswered_late
                  FROM client_shortlist_links
                 WHERE tenant_id = :t AND client_id = :c AND created_at > now() - make_interval(days => :d)
                """,
                new MapSqlParameterSource("t", tenant).addValue("c", clientId).addValue("d", RESPONSIVENESS_DAYS),
                (rs, n) -> {
                    double median = rs.getDouble("median_hours");
                    Double hours = rs.wasNull() ? null : Math.round(median * 10) / 10.0;
                    return new Responsiveness(RESPONSIVENESS_DAYS, rs.getInt("links"), rs.getInt("answered"), hours,
                            rs.getInt("answered_late"), rs.getInt("unanswered_late"));
                });
    }

    /** Answers a client's question on the links they already hold, under what they have read so far. */
    @Transactional
    public void answer(UUID submittalId, String answer, UUID actorUserId) {
        UUID tenant = TenantContext.requireTenant();
        String text = trim(answer);
        if (submittalId == null || text == null) throw invalid("Write the answer for the client");
        if (hasContactDetails(text)) throw contactDetails();
        List<Map<String, Object>> held = jdbc.queryForList(
                """
                SELECT i.link_id, i.summary, i.mask_name, l.name_display, s.candidate_profile_id
                  FROM client_shortlist_items i
                  JOIN client_shortlist_links l ON l.id = i.link_id AND l.tenant_id = :t
                  JOIN submittals s ON s.id = i.submittal_id AND s.tenant_id = :t
                 WHERE i.tenant_id = :t AND i.submittal_id = :s AND l.revoked_at IS NULL AND l.expires_at > now()
                """,
                new MapSqlParameterSource("t", tenant).addValue("s", submittalId));
        if (held.isEmpty()) {
            throw new ApplicationException(ApplicationErrorCodes.SHORTLIST_CLOSED, HttpStatus.CONFLICT,
                    "The client has no open link for this person. Make a new shortlist link with the answer in it.");
        }
        String real = null;
        Map<UUID, String> next = new java.util.LinkedHashMap<>();
        for (Map<String, Object> h : held) {
            String answerText = text;
            if (NameDisplay.INITIALS.name().equals(h.get("name_display"))) {
                if (real == null) real = candidateNames.fullName(tenant, (UUID) h.get("candidate_profile_id"));
                NameMask.check(List.of(real));
                answerText = NameMask.mask(text, NameMask.names(real, (String) h.get("mask_name")));
            }
            String before = (String) h.get("summary");
            String combined = (before == null ? "" : before + "\n") + answerText;
            // A number split between what was already shared and this answer is still a number.
            if (hasContactDetails(combined)) throw contactDetails();
            if (combined.length() > MAX_SUMMARY) {
                int room = MAX_SUMMARY - (before == null ? 0 : before.length() + 1);
                throw invalid("Keep the answer to " + Math.max(0, room) + " characters");
            }
            next.put((UUID) h.get("link_id"), combined);
        }
        for (Map.Entry<UUID, String> e : next.entrySet()) {
            jdbc.update("UPDATE client_shortlist_items SET summary = :sum WHERE tenant_id = :t AND link_id = :l AND submittal_id = :s",
                    new MapSqlParameterSource("t", tenant).addValue("l", e.getKey()).addValue("s", submittalId)
                            .addValue("sum", e.getValue()));
        }
        submittals.recordClientUpdate(submittalId, null, "You answered the client's question", actorUserId);
    }

    // ---- Client side: the token is the only key; the tenant comes from the link row. ----

    @Transactional
    public ClientView lookup(String token) {
        Link link = link(token);
        jdbc.update(
                "UPDATE client_shortlist_links SET first_viewed_at = coalesce(first_viewed_at, now()), last_viewed_at = now()"
                        + " WHERE id = :id AND tenant_id = :t",
                new MapSqlParameterSource("id", link.id()).addValue("t", link.tenantId()));
        return view(link);
    }

    @Transactional
    public ClientView respond(
            String token, UUID submittalId, Decision decision, PassReason reason, String note) {
        return respond(token, submittalId, decision, reason, note, null);
    }

    @Transactional
    public ClientView respond(
            String token, UUID submittalId, Decision decision, PassReason reason, String note, String availability) {
        Link link = link(token);
        if (!link.open()) throw closed();
        if (decision == null) throw invalid("Choose Interview, Pass or Need more info");
        String text = trim(note);
        if (text != null && text.length() > MAX_CLIENT_NOTE) {
            throw invalid("A note can be at most " + MAX_CLIENT_NOTE + " characters");
        }
        String times = trim(availability);
        if (times != null && decision != Decision.INTERVIEW) throw invalid("Interview times go only with Interview");
        if (times != null && times.length() > MAX_AVAILABILITY) {
            throw invalid("Interview times can be at most " + MAX_AVAILABILITY + " characters");
        }
        if (decision == Decision.MORE_INFO && text == null) throw invalid("Write what you need to know");
        if (reason != null && decision != Decision.PASS) throw invalid("A reason goes only with a pass");
        // The client is never held up for words, but "fit" without any gives nothing to act on.
        boolean onlyFit = reason == PassReason.FIT && text == null;
        Integer shared = jdbc.queryForObject(
                "SELECT count(*) FROM client_shortlist_items WHERE link_id = :l AND submittal_id = :s AND tenant_id = :t",
                new MapSqlParameterSource("l", link.id()).addValue("s", submittalId).addValue("t", link.tenantId()),
                Integer.class);
        if (shared == null || shared == 0) throw notFound();
        // One answer at a time per submittal: the check, the status, the step and the draft all happen
        // under this lock, so two answers at once cannot leave a draft that disagrees with the status.
        List<UUID> locked = jdbc.queryForList(
                "SELECT s.id FROM submittals s WHERE s.tenant_id = :t AND s.id = :s FOR UPDATE OF s",
                new MapSqlParameterSource("t", link.tenantId()).addValue("s", submittalId), UUID.class);
        if (locked.isEmpty()) throw notFound();
        // Without this a client holding an old link could move an offer back to interview, or pass
        // after an offer. See CAN_ANSWER. A submittal of another firm is simply not found.
        List<Boolean> canAnswer = jdbc.queryForList(
                "SELECT " + CAN_ANSWER + " FROM submittals s WHERE s.tenant_id = :t AND s.id = :s",
                new MapSqlParameterSource("t", link.tenantId()).addValue("s", submittalId).addValue("l", link.id()),
                Boolean.class);
        if (canAnswer.isEmpty()) throw notFound();
        if (!Boolean.TRUE.equals(canAnswer.get(0))) {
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
            SubmittalEntity s = submittals.recordLinkAnswer(
                    submittalId,
                    link.id(),
                    switch (decision) {
                        case INTERVIEW -> SubmittalStatus.INTERVIEW;
                        case PASS -> SubmittalStatus.CLIENT_PASSED;
                        case MORE_INFO -> SubmittalStatus.CLIENT_REVIEWING;
                    },
                    onlyFit ? PassReason.NOT_SAID : reason,
                    said + (who.length() > room ? who.substring(0, room) : who) + after,
                    times);
            // The view below reads with SQL, so the client's answer must be written first.
            submittalRows.flush();
            // A changed answer replaces the step and the draft the earlier one made; it never adds more.
            UUID owner = s.getOwnerUserId() != null ? s.getOwnerUserId() : link.createdBy();
            if (decision == Decision.INTERVIEW && owner != null) {
                steps.fromClientInterview(s.getId(), s.getCandidateProfileId(), owner,
                        bookingText(link.contactName(), times), nextBusinessDay(LocalDate.now(ZoneOffset.UTC)));
            } else {
                steps.dropClientInterview(s.getId());
            }
            candidateUpdates.afterClientAnswer(s, switch (decision) {
                case INTERVIEW -> "interviewing";
                case PASS -> "not_progressing";
                case MORE_INFO -> null;
            }, null);
            // IATS-273: the capture audit counts link answers too.
            UUID logged = decisions.log(link.tenantId(), s.getId(), switch (decision) {
                case INTERVIEW -> SubmittalDecisions.Decision.INTERVIEW;
                case PASS -> SubmittalDecisions.Decision.PASS;
                case MORE_INFO -> SubmittalDecisions.Decision.QUESTION;
            }, s.getPassReason(), SubmittalDecisions.Channel.link, Instant.now(), null, null,
                    link.replyByZone() != null ? link.replyByZone() : "UTC", null);
            if (decision != Decision.MORE_INFO) decisions.resolveOpen(link.tenantId(), s.getId(), null, logged);
        } finally {
            if (previous == null) TenantContext.clear();
            else TenantContext.setCurrentTenant(previous);
        }
        // Only a decision counts as the client's first answer: a question does not (responsiveness).
        jdbc.update(
                decision == Decision.MORE_INFO
                        ? "UPDATE client_shortlist_links SET last_response_at = now() WHERE id = :id AND tenant_id = :t"
                        : "UPDATE client_shortlist_links SET last_response_at = now(), first_response_at = coalesce(first_response_at, now())"
                                + " WHERE id = :id AND tenant_id = :t",
                new MapSqlParameterSource("id", link.id()).addValue("t", link.tenantId()));
        return view(link);
    }

    private record Link(
            UUID id, UUID tenantId, UUID jobId, String contactName, Instant expiresAt, boolean open,
            UUID createdBy, Instant replyBy, String replyByZone, String firmName, NameDisplay nameDisplay) {}

    private Link link(String token) {
        if (token == null || token.isBlank() || token.length() > 100) throw notFound();
        List<Link> found = jdbc.query(
                "SELECT id, tenant_id, job_id, contact_name, expires_at, revoked_at, created_by_user_id, reply_by, reply_by_zone,"
                        + " firm_name, name_display"
                        + " FROM client_shortlist_links WHERE token_hash = :h",
                new MapSqlParameterSource("h", InterviewBookingService.hash(token.trim())),
                (rs, n) -> {
                    Instant expires = rs.getTimestamp("expires_at").toInstant();
                    return new Link(rs.getObject("id", UUID.class), rs.getObject("tenant_id", UUID.class),
                            rs.getObject("job_id", UUID.class), rs.getString("contact_name"), expires,
                            rs.getTimestamp("revoked_at") == null && expires.isAfter(Instant.now()),
                            rs.getObject("created_by_user_id", UUID.class), rs.getTimestamp("reply_by").toInstant(),
                            rs.getString("reply_by_zone"),
                            rs.getString("firm_name"), NameDisplay.valueOf(rs.getString("name_display")));
                });
        if (found.isEmpty()) throw notFound();
        return found.get(0);
    }

    private ClientView view(Link link) {
        List<ClientItem> people = new ArrayList<>(jdbc.query(
                """
                SELECT i.submittal_id, i.display_name, i.summary, s.status, s.latest_note, %s AS can_answer
                  FROM client_shortlist_items i
                  JOIN submittals s ON s.id = i.submittal_id AND s.tenant_id = :t
                 WHERE i.link_id = :l AND i.tenant_id = :t
                 ORDER BY i.position
                """.formatted(CAN_ANSWER),
                new MapSqlParameterSource("l", link.id()).addValue("t", link.tenantId()),
                (rs, n) -> {
                    SubmittalStatus st = SubmittalStatus.valueOf(rs.getString("status"));
                    String name = rs.getString("display_name");
                    boolean initials = link.nameDisplay() == NameDisplay.INITIALS;
                    // Applied here too, on the server: the client's browser never receives the full name.
                    return new ClientItem(rs.getObject("submittal_id", UUID.class), initials ? initials(name) : name,
                            // Masked against the name on record when it was written (see create and answer).
                            rs.getString("summary"),
                            clientStatus(st, rs.getString("latest_note")), link.open() && rs.getBoolean("can_answer"));
                }));
        return new ClientView(link.contactName(), link.jobId(), link.expiresAt(), link.open(), people,
                link.firmName(), link.replyBy(), link.replyByZone());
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

    static String initials(String name) {
        return NameMask.initials(name);
    }

    private static final Pattern EMAIL = Pattern.compile("[\\w.+-]+@[\\w-]+(\\.[\\w-]+)+");
    private static final Pattern NUMBERISH = Pattern.compile("\\+?\\(?\\d[\\d\\s().-]{6,}\\d");

    /** An email address, or a run of ten or more digits written like a phone number. */
    static boolean hasContactDetails(String text) {
        if (text == null) return false;
        if (EMAIL.matcher(text).find()) return true;
        Matcher m = NUMBERISH.matcher(text);
        while (m.find()) {
            if (m.group().chars().filter(Character::isDigit).count() >= 10) return true;
        }
        return false;
    }

    /** The end of the UTC day, two weekdays after {@code now}. Public holidays are not known yet. */
    static Instant defaultReplyBy(Instant now) {
        LocalDate day = LocalDate.ofInstant(now, ZoneOffset.UTC);
        for (int i = 0; i < REPLY_BUSINESS_DAYS; i++) day = nextBusinessDay(day);
        return day.plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant().minusSeconds(1);
    }

    public static boolean isRegionZone(String zone) {
        return zone.length() <= 64 && !zone.startsWith("SystemV/") && java.time.ZoneId.getAvailableZoneIds().contains(zone);
    }

    static LocalDate nextBusinessDay(LocalDate day) {
        LocalDate next = day.plusDays(1);
        while (next.getDayOfWeek() == DayOfWeek.SATURDAY || next.getDayOfWeek() == DayOfWeek.SUNDAY) {
            next = next.plusDays(1);
        }
        return next;
    }

    static String bookingText(String contactName, String times) {
        String text = "Book the interview" + (times == null ? "" : ". " + contactName + " offered: " + times);
        return text.length() <= NextStepService.MAX_BODY ? text : text.substring(0, NextStepService.MAX_BODY - 1) + "…";
    }

    private static List<String> strings(Array array) throws SQLException {
        if (array == null) return List.of();
        Object[] values = (Object[]) array.getArray();
        return Arrays.stream(values).map(String::valueOf).toList();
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

    private static ApplicationException contactDetails() {
        return invalid("Leave out email addresses and phone numbers: a client reaches people through you, so contact details never go on a shortlist");
    }

    private static ApplicationException closed() {
        return new ApplicationException(ApplicationErrorCodes.SHORTLIST_CLOSED, HttpStatus.CONFLICT,
                "This link is closed. Contact the recruiter.");
    }

    private static ApplicationException invalid(String message) {
        return new ApplicationException(ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, message);
    }
}
