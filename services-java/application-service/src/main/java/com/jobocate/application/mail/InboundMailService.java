package com.jobocate.application.mail;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.application.AiArtifactService;
import com.jobocate.application.application.AiArtifactService.ArtifactReady;
import com.jobocate.application.application.AiArtifactService.RequestArtifactCommand;
import com.jobocate.application.application.ReplyHolds;
import com.jobocate.application.application.SubmittalDecisions;
import com.jobocate.application.application.SubmittalDecisions.Channel;
import com.jobocate.application.application.SubmittalDecisions.Decision;
import com.jobocate.application.application.SubmittalService;
import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.infrastructure.persistence.AiArtifactJpaRepository;
import com.jobocate.application.infrastructure.persistence.AiArtifactKind;
import com.jobocate.application.infrastructure.persistence.AiArtifactSubjectType;
import com.jobocate.application.infrastructure.persistence.SubmittalEntity.PassReason;
import com.jobocate.platform.tenant.TenantContext;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Client replies received on agency reply subdomains (IATS-273).
 *
 * <ul>
 *   <li>The tenant comes only from the recipient's VERIFIED reply host and, for {@code s-<token>@},
 *       the thread row that token hashes to. Never from a header. A message whose recipients belong
 *       to more than one firm is refused.
 *   <li>{@code s-<token>@} goes to its thread; mail to a recruiter's From address is matched by
 *       In-Reply-To/References, else goes to the firm's review list; {@code decisions@} goes to the
 *       forwarding inbox for a recruiter to assign.
 *   <li>Each reply gets a proposed decision from the AI worker. It is only a proposal: a person
 *       confirms it. One click is offered only for a confident reply on a single-submittal thread
 *       whose sender is shown to be authentic (DMARC pass, or an aligned SPF or DKIM pass);
 *       anything else needs the full review, and a sender warning must be acknowledged.
 *   <li>Auto-replies and bounces are kept but never proposed or counted as decisions.
 * </ul>
 */
@Service
public class InboundMailService {

    private static final Logger log = LoggerFactory.getLogger(InboundMailService.class);
    static final String DECISIONS = "decisions";
    static final double ONE_CLICK_CONFIDENCE = 0.85;
    /** A proposal still pending after this is shown as failed, so a person reads the reply. */
    static final Duration PROPOSAL_TIMEOUT = Duration.ofMinutes(10);
    static final int MAX_BODY = 200_000;
    static final int MAX_CLASSIFY = 8000;
    static final int MAX_SPAN = 500;
    static final Set<String> SPF_BAD = Set.of("fail", "softfail", "permerror");
    static final Set<String> DKIM_BAD = Set.of("fail", "permerror");
    static final Set<String> DMARC_BAD = Set.of("fail", "permerror");
    static final Set<String> OPEN_SUBMITTAL = Set.of("CLIENT_REVIEWING", "INTERVIEW", "OFFER");

    private final NamedParameterJdbcTemplate jdbc;
    private final MailDomainService domains;
    private final MailSenderService senders;
    private final AiArtifactService ai;
    private final AiArtifactJpaRepository artifacts;
    private final SubmittalDecisions decisions;
    private final SubmittalService submittals;
    private final ObjectMapper json;
    private final ReplyHolds holds;
    private final Verp verp;
    private final int classifyPerHour;

    public InboundMailService(
            NamedParameterJdbcTemplate jdbc,
            MailDomainService domains,
            MailSenderService senders,
            AiArtifactService ai,
            AiArtifactJpaRepository artifacts,
            SubmittalDecisions decisions,
            SubmittalService submittals,
            ObjectMapper json,
            ReplyHolds holds,
            Verp verp,
            @Value("${jobocate.mail.classify-per-hour:200}") int classifyPerHour) {
        this.holds = holds;
        this.verp = verp;
        this.classifyPerHour = Math.max(0, classifyPerHour);
        this.jdbc = jdbc;
        this.domains = domains;
        this.senders = senders;
        this.ai = ai;
        this.artifacts = artifacts;
        this.decisions = decisions;
        this.submittals = submittals;
        this.json = json;
    }

    // ---- Internal: inbound-mail-service ----

    /** {@code aligned}: an SPF or DKIM pass aligned with the From domain under the sender's DMARC modes. */
    public record Auth(String spf, String spfDomain, String dkim, String dkimDomain, String dmarc, Boolean aligned) {}

    public record AttachmentMeta(String filename, String contentType, Long size) {}

    public record Incoming(
            String rawSha256, String messageId, String envelopeFrom, List<String> recipients, String fromAddress,
            String fromName, List<String> to, List<String> cc, String subject, String inReplyTo, List<String> references,
            String date, String receivedAt, String textBody, List<AttachmentMeta> attachments, boolean autoSubmitted,
            boolean bounce, Auth auth, String remoteIp, String helo, String dsnAction) {}

    public record Received(UUID id, String route, boolean duplicate) {}

    /** Where one recipient address lands. */
    record Target(UUID tenant, String route, UUID threadId, UUID submittalId, String address, Verp.Bounced bounceFor) {}

    @Transactional(readOnly = true)
    public boolean accepts(String address) {
        return target(address).isPresent();
    }

    Optional<Target> target(String address) {
        String a = DomainNames.address(address);
        if (a == null) return Optional.empty();
        String local = a.substring(0, a.indexOf('@'));
        Optional<MailDomainService.Row> d = domains.receivingReplyHost(a.substring(a.indexOf('@') + 1));
        if (d.isEmpty()) return Optional.empty();
        UUID tenant = d.get().tenantId();
        boolean sending = "VERIFIED".equals(d.get().status());
        if (local.startsWith("s-") && local.length() > 2) {
            return jdbc.query("SELECT id, submittal_id FROM mail_threads WHERE tenant_id = :t AND token_hash = :h",
                    new MapSqlParameterSource("t", tenant).addValue("h", SubmittalMailService.hash(local.substring(2))),
                    (rs, n) -> new Target(tenant, "THREAD", rs.getObject("id", UUID.class), rs.getObject("submittal_id", UUID.class), a, null))
                    .stream().findFirst();
        }
        // A demoted domain receives replies on its existing threads only.
        if (!sending) return Optional.empty();
        if (DECISIONS.equals(local)) return Optional.of(new Target(tenant, "FORWARDING", null, null, a, null));
        // Delivery reports for what Insyght sent: kept, never read as a decision.
        if (SubmittalMailService.BOUNCES.equals(local)) return Optional.of(new Target(tenant, "REVIEW", null, null, a, null));
        // VERP: a delivery report names the exact message it is about, with a token only Insyght can make.
        if (local.startsWith(SubmittalMailService.BOUNCES + "+")) {
            Verp.Bounced about = verp.verify(tenant, local.substring(SubmittalMailService.BOUNCES.length() + 1));
            return about == null ? Optional.empty() : Optional.of(new Target(tenant, "REVIEW", null, null, a, about));
        }
        return senders.userByLocalPart(tenant, local).map(u -> new Target(tenant, "SENDER", null, null, a, null));
    }

    private static int rank(String route) {
        return switch (route) {
            case "THREAD" -> 0;
            case "SENDER" -> 1;
            case "FORWARDING" -> 2;
            default -> 3;
        };
    }

    @Transactional
    public Received receive(Incoming in) {
        if (in == null || in.recipients() == null || in.recipients().isEmpty() || in.recipients().size() > 100) {
            throw MailErrors.invalid("recipients are required");
        }
        List<Target> targets = new ArrayList<>();
        for (String r : in.recipients()) target(r).ifPresent(targets::add);
        if (targets.isEmpty()) throw MailErrors.notFound(ApplicationErrorCodes.MAIL_NOT_FOUND, "Unknown recipient");
        if (targets.stream().map(Target::tenant).distinct().count() > 1) {
            // Defence in depth: inbound-mail-service already keeps one recipient domain per transaction.
            throw MailErrors.conflict(ApplicationErrorCodes.MAIL_RECIPIENTS_SPAN_TENANTS, "Recipients belong to more than one firm");
        }
        Target best = targets.stream().min((a, b) -> Integer.compare(rank(a.route()), rank(b.route()))).orElseThrow();
        UUID tenant = best.tenant();
        String messageId = header(in.messageId(), 998);
        String key = dedupKey(messageId == null ? null : messageId + "|" + best.address(), in.rawSha256());
        if (key == null) throw MailErrors.invalid("rawSha256 or messageId is required");
        MapSqlParameterSource byKey = new MapSqlParameterSource("t", tenant).addValue("k", key);
        List<UUID> existing = jdbc.queryForList("SELECT id FROM mail_messages WHERE tenant_id = :t AND dedup_key = :k", byKey, UUID.class);
        if (!existing.isEmpty()) return new Received(existing.get(0), routeOf(tenant, existing.get(0)), true);

        String route = best.route();
        UUID thread = best.threadId();
        UUID submittal = best.submittalId();
        // Addressed to two or more threads at once: no single submittal, so a person sorts it out.
        if (targets.stream().map(Target::threadId).filter(x -> x != null).distinct().count() > 1) {
            route = "REVIEW";
            thread = null;
            submittal = null;
        }
        List<String> refs = new ArrayList<>();
        if (in.references() != null) {
            in.references().stream().limit(50).map(r -> header(r, 998)).filter(r -> r != null).forEach(refs::add);
        }
        String inReplyTo = header(in.inReplyTo(), 998);
        if ("SENDER".equals(route)) {
            // In-Reply-To first; References only when it names nothing of ours. Several threads: review.
            List<Map<String, Object>> match = inReplyTo == null ? List.of() : sentAs(tenant, List.of(inReplyTo));
            if (match.isEmpty() && !refs.isEmpty()) match = sentAs(tenant, refs);
            if (match.size() == 1) {
                thread = (UUID) match.get(0).get("thread_id");
                submittal = (UUID) match.get(0).get("submittal_id");
            } else {
                route = "REVIEW";
            }
        }
        boolean auto = in.autoSubmitted() || in.bounce();
        // An auto-reply on a live thread (out of office) stays in the list and holds chases; only
        // delivery reports and auto-mail with no thread are closed as "not a decision".
        boolean closeAsAuto = in.bounce() || (auto && submittal == null);
        String text = cleanBody(in.textBody());
        String body = text == null ? null : text.length() > MAX_BODY ? text.substring(0, MAX_BODY) : text;
        boolean propose = !auto && body != null && !body.isBlank()
                && !(("REVIEW".equals(route) || "FORWARDING".equals(route)) && dmarcFailed(in.auth()))
                && underQuota(tenant);
        List<String> headerTo = new ArrayList<>();
        if (in.to() != null) in.to().stream().limit(50).forEach(headerTo::add);
        if (in.cc() != null) in.cc().stream().limit(50).forEach(headerTo::add);
        boolean addressed = headerTo.stream().map(DomainNames::asciiAddress).anyMatch(x -> x != null && x.equals(best.address()));
        Instant headerDate = instant(in.date()).orElse(null);
        Instant at = instant(in.receivedAt()).orElse(Instant.now());
        UUID id = UUID.randomUUID();
        jdbc.update(
                """
                INSERT INTO mail_messages (id, tenant_id, thread_id, submittal_id, direction, route, message_id, dedup_key,
                       in_reply_to, references_ids, from_address, from_name, to_addresses, subject, body_text, attachments,
                       auth, auto_submitted, bounce, at, proposal_status, resolution, resolved_at, addressed_in_header,
                       header_date)
                VALUES (:id, :t, :th, :s, 'INBOUND', :r, :m, :k, :irt, :refs, :f, :fn, :to, :subj, :b,
                        CAST(:att AS jsonb), CAST(:auth AS jsonb), :auto, :bounce, :at, :ps, :res, :resAt, :addr, :hd)
                ON CONFLICT (tenant_id, dedup_key) WHERE dedup_key IS NOT NULL DO NOTHING
                """,
                new MapSqlParameterSource("id", id).addValue("t", tenant).addValue("th", thread).addValue("s", submittal)
                        .addValue("r", route).addValue("m", messageId).addValue("k", key).addValue("irt", inReplyTo)
                        .addValue("refs", refs.isEmpty() ? null : String.join(" ", refs))
                        .addValue("f", DomainNames.asciiAddress(in.fromAddress())).addValue("fn", header(in.fromName(), 200))
                        .addValue("to", headerTo.isEmpty() ? null : String.join(", ", headerTo))
                        .addValue("addr", addressed).addValue("hd", headerDate == null ? null : Timestamp.from(headerDate))
                        .addValue("subj", header(in.subject(), 998)).addValue("b", body)
                        .addValue("att", toJson(in.attachments() == null ? List.of() : in.attachments().stream().limit(100).toList()))
                        .addValue("auth", toJson(in.auth())).addValue("auto", in.autoSubmitted()).addValue("bounce", in.bounce())
                        .addValue("at", Timestamp.from(at))
                        .addValue("ps", propose ? "PENDING" : "NONE")
                        .addValue("res", closeAsAuto ? "NOT_A_DECISION" : null)
                        .addValue("resAt", closeAsAuto ? Timestamp.from(Instant.now()) : null));
        UUID stored = jdbc.queryForList("SELECT id FROM mail_messages WHERE tenant_id = :t AND dedup_key = :k", byKey, UUID.class).get(0);
        if (!stored.equals(id)) return new Received(stored, routeOf(tenant, stored), true);
        if (propose) classify(tenant, id, header(in.subject(), 998), body);
        // Only a real "Action: failed" delivery report, sent to the VERP address of that very message,
        // marks it bounced. A visible Message-ID alone is never trusted.
        if (in.bounce() && "failed".equals(in.dsnAction()) && best.bounceFor() != null && best.bounceFor().copy()) {
            // The recruiter's own copy bounced: it says nothing about the client's email.
            log.info("bounce of a recruiter copy ignored tenant={}", tenant);
        } else if (in.bounce() && "failed".equals(in.dsnAction()) && best.bounceFor() != null) {
            jdbc.update(
                    """
                    UPDATE mail_messages SET delivery_status = 'BOUNCED'
                     WHERE tenant_id = :t AND id = :m AND direction = 'OUTBOUND' AND route = 'OUTBOUND'
                    """, new MapSqlParameterSource("t", tenant).addValue("m", best.bounceFor().messageRow()));
        }
        log.info("inbound mail stored tenant={} route={} auto={} bounce={}", tenant, route, in.autoSubmitted(), in.bounce());
        return new Received(id, route, false);
    }

    private List<Map<String, Object>> sentAs(UUID tenant, List<String> ids) {
        return jdbc.queryForList(
                """
                SELECT DISTINCT thread_id, submittal_id FROM mail_messages
                 WHERE tenant_id = :t AND direction = 'OUTBOUND' AND route = 'OUTBOUND' AND message_id IN (:ids)
                """, new MapSqlParameterSource("t", tenant).addValue("ids", ids));
    }

    private static boolean dmarcFailed(Auth auth) {
        return auth != null && DMARC_BAD.contains(lower(auth.dmarc()));
    }

    /** M2: at most JOBOCATE_MAIL_CLASSIFY_PER_HOUR proposals per firm per hour; the rest wait for a person. */
    private boolean underQuota(UUID tenant) {
        Integer n = jdbc.queryForObject(
                "SELECT count(*) FROM ai_artifacts WHERE tenant_id = :t AND kind = 'CLIENT_REPLY_DECISION' AND created_at > now() - interval '1 hour'",
                new MapSqlParameterSource("t", tenant), Integer.class);
        return n == null || n < classifyPerHour;
    }

    private void classify(UUID tenant, UUID mailId, String subject, String body) {
        UUID previous = TenantContext.currentTenantOrNull();
        try {
            TenantContext.setCurrentTenant(tenant);
            Map<String, Object> inputs = new LinkedHashMap<>();
            if (subject != null) inputs.put("subject", subject);
            inputs.put("body", body.length() > MAX_CLASSIFY ? body.substring(0, MAX_CLASSIFY) : body);
            inputs.put("passReasons", Arrays.stream(PassReason.values()).map(Enum::name).toList());
            UUID artifact = ai.request(new RequestArtifactCommand(
                    AiArtifactKind.CLIENT_REPLY_DECISION, AiArtifactSubjectType.INBOUND_MAIL, mailId, null, null, null,
                    "reply-decision-v1", null, inputs, true, "reply-decision:" + mailId, null, null)).getId();
            jdbc.update("UPDATE mail_messages SET proposal_artifact_id = :a WHERE tenant_id = :t AND id = :id",
                    new MapSqlParameterSource("a", artifact).addValue("t", tenant).addValue("id", mailId));
        } finally {
            if (previous == null) TenantContext.clear();
            else TenantContext.setCurrentTenant(previous);
        }
    }

    /** The worker's proposal, checked again here: labels, reason, confidence, and a quote that is really in the mail. */
    @EventListener
    public void onArtifactReady(ArtifactReady e) {
        if (e.kind() != AiArtifactKind.CLIENT_REPLY_DECISION) return;
        var artifact = artifacts.findByTenantIdAndId(e.tenantId(), e.artifactId()).orElse(null);
        if (artifact == null) return;
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT id, body_text FROM mail_messages WHERE tenant_id = :t AND proposal_artifact_id = :a",
                new MapSqlParameterSource("t", e.tenantId()).addValue("a", e.artifactId()));
        if (rows.isEmpty()) return;
        Proposal p = parse(artifact.getOutputText(), (String) rows.get(0).get("body_text"));
        jdbc.update(
                """
                UPDATE mail_messages SET proposal_status = 'READY', proposal_decision = :d, proposal_reason = :r,
                       proposal_confidence = :c, proposal_span = :sp
                 WHERE tenant_id = :t AND id = :id
                """,
                new MapSqlParameterSource("t", e.tenantId()).addValue("id", rows.get(0).get("id")).addValue("d", p.decision())
                        .addValue("r", p.passReason()).addValue("c", BigDecimal.valueOf(p.confidence()))
                        .addValue("sp", p.span()));
    }

    public record Proposal(String decision, String passReason, double confidence, String span) {}

    Proposal parse(String output, String body) {
        try {
            JsonNode n = json.readTree(output == null ? "" : output);
            String d = n.path("decision").asText("");
            if (!Set.of("INTERVIEW", "PASS", "QUESTION", "OTHER").contains(d)) return other();
            String given = n.path("passReason").isTextual() ? n.path("passReason").asText() : null;
            boolean known = given != null && Arrays.stream(PassReason.values()).anyMatch(x -> x.name().equals(given));
            String r = "PASS".equals(d) ? (known ? given : PassReason.NOT_SAID.name()) : null;
            double c = n.path("confidence").isNumber() ? n.path("confidence").asDouble() : 0;
            if (Double.isNaN(c)) c = 0;
            c = Math.max(0, Math.min(1, c));
            String span = n.path("span").isTextual() ? n.path("span").asText() : null;
            if (span != null && (span.isBlank() || span.length() > MAX_SPAN || body == null || !body.contains(span))) {
                span = null;
                c = Math.min(c, 0.5);
            }
            return new Proposal(d, r, Math.round(c * 1000) / 1000.0, span);
        } catch (Exception ex) {
            return other();
        }
    }

    private static Proposal other() {
        return new Proposal("OTHER", null, 0, null);
    }

    // ---- Recruiter side ----

    public record InboundView(
            UUID id, UUID threadId, UUID submittalId, String route, String fromAddress, String fromName, String subject,
            String bodyText, Instant receivedAt, boolean autoSubmitted, boolean bounce, Map<String, Object> auth,
            Proposal proposal, String proposalStatus, boolean oneClick, String authWarning, String resolution,
            Instant resolvedAt) {}

    private static final String VIEW = """
            SELECT id, thread_id, submittal_id, route, from_address, from_name, subject, body_text, at, auto_submitted, bounce,
                   auth::text AS auth, proposal_status, proposal_decision, proposal_reason, proposal_confidence, proposal_span,
                   resolution, resolved_at,
                   (SELECT th.client_email FROM mail_threads th
                     WHERE th.id = mail_messages.thread_id AND th.tenant_id = mail_messages.tenant_id) AS thread_email,
                   (SELECT su.status FROM submittals su
                     WHERE su.id = mail_messages.submittal_id AND su.tenant_id = mail_messages.tenant_id) AS submittal_status,
                   reassigned, addressed_in_header, header_date,
                   (SELECT ar.status FROM ai_artifacts ar
                     WHERE ar.id = mail_messages.proposal_artifact_id AND ar.tenant_id = mail_messages.tenant_id) AS artifact_status
              FROM mail_messages WHERE tenant_id = :t AND direction = 'INBOUND'
            """;

    @Transactional(readOnly = true)
    public List<InboundView> list(boolean openOnly) {
        UUID tenant = TenantContext.requireTenant();
        return jdbc.query(VIEW + (openOnly ? " AND resolution IS NULL" : "") + " ORDER BY at DESC LIMIT 200",
                new MapSqlParameterSource("t", tenant), this::view);
    }

    private InboundView one(UUID tenant, UUID id, boolean lock) {
        return jdbc.query(VIEW + " AND id = :id" + (lock ? " FOR UPDATE" : ""),
                        new MapSqlParameterSource("t", tenant).addValue("id", id), this::view)
                .stream().findFirst()
                .orElseThrow(() -> MailErrors.notFound(ApplicationErrorCodes.MAIL_NOT_FOUND, "Reply not found"));
    }

    /**
     * A person confirms a decision from a reply. The mail row is locked, so two people (or a double
     * click) confirm it once. The decision is always the person's explicit choice. One click
     * ({@code reviewed=false}) is accepted only when the server itself offers it for this reply and
     * the choice is the proposed decision; a reply with a sender warning can never be confirmed in
     * one click and needs the warning acknowledged in the review.
     */
    @Transactional
    public InboundView confirm(UUID id, UUID submittalId, Decision decision, PassReason reason, String note,
                               boolean reviewed, boolean warningAcknowledged, UUID actor) {
        UUID tenant = TenantContext.requireTenant();
        if (actor == null) throw MailErrors.invalid("A person must confirm a decision");
        if (decision == null) throw MailErrors.invalid("Choose the decision");
        InboundView seen = one(tenant, id, false);
        UUID lockFirst = seen.submittalId() != null && submittalId == null ? seen.submittalId()
                : submittalId != null ? submittalId : null;
        if (lockFirst != null) {
            jdbc.queryForList("SELECT id FROM submittals WHERE tenant_id = :t AND id = :s FOR UPDATE",
                    new MapSqlParameterSource("t", tenant).addValue("s", lockFirst), UUID.class);
        }
        InboundView m = one(tenant, id, true);
        if (m.resolution() != null) {
            throw MailErrors.conflict(ApplicationErrorCodes.MAIL_ALREADY_RESOLVED, "This reply was already dealt with");
        }
        boolean moved = submittalId != null && m.submittalId() != null && !submittalId.equals(m.submittalId());
        UUID target = m.submittalId() != null && !moved ? m.submittalId() : submittalId;
        boolean oneClick = m.oneClick() && !moved && m.proposal() != null && decision.name().equals(m.proposal().decision());
        if (!reviewed && !oneClick) {
            throw MailErrors.conflict(ApplicationErrorCodes.MAIL_REVIEW_REQUIRED,
                    "Check this reply in full before recording a decision from it");
        }
        if (m.authWarning() != null && !(reviewed && warningAcknowledged)) {
            throw MailErrors.conflict(ApplicationErrorCodes.MAIL_REVIEW_REQUIRED,
                    "The sender of this reply could not be verified. Read it and confirm you have checked who sent it.");
        }
        if (target == null) throw MailErrors.invalid("Choose the submittal this reply is about");
        Channel channel = switch (m.route()) {
            case "THREAD" -> Channel.thread_reply;
            case "FORWARDING" -> Channel.forwarded;
            case "CALL" -> Channel.phone;
            default -> Channel.from_reply;
        };
        decisions.apply(target, decision, reason, note, channel, m.receivedAt(), id, actor, senders.zoneOf(tenant, actor));
        jdbc.update(
                """
                UPDATE mail_messages SET resolution = 'CONFIRMED', resolved_at = now(), resolved_by_user_id = :u, submittal_id = :s,
                       thread_id = CASE WHEN :moved THEN NULL ELSE thread_id END,
                       reassigned = reassigned OR :moved
                 WHERE tenant_id = :t AND id = :id
                """,
                new MapSqlParameterSource("t", tenant).addValue("id", id).addValue("u", actor).addValue("s", target)
                        .addValue("moved", moved));
        return one(tenant, id, false);
    }

    @Transactional
    public InboundView dismiss(UUID id, UUID actor) {
        UUID tenant = TenantContext.requireTenant();
        if (actor == null) throw MailErrors.invalid("A person must dismiss a reply");
        InboundView m = one(tenant, id, true);
        if (m.resolution() != null) {
            throw MailErrors.conflict(ApplicationErrorCodes.MAIL_ALREADY_RESOLVED, "This reply was already dealt with");
        }
        jdbc.update("UPDATE mail_messages SET resolution = 'DISMISSED', resolved_at = now(), resolved_by_user_id = :u"
                        + " WHERE tenant_id = :t AND id = :id",
                new MapSqlParameterSource("t", tenant).addValue("id", id).addValue("u", actor));
        return one(tenant, id, false);
    }

    /** A call with the client and no decision yet: it holds chases until a decision is logged or it is dismissed. */
    @Transactional
    public InboundView logCall(UUID submittalId, String note, UUID actor) {
        UUID tenant = TenantContext.requireTenant();
        submittals.get(submittalId);
        String text = note == null ? "" : note.strip();
        if (text.isEmpty() || text.length() > SubmittalService.MAX_NOTE) {
            throw MailErrors.invalid("Write what was said, up to " + SubmittalService.MAX_NOTE + " characters");
        }
        UUID id = UUID.randomUUID();
        jdbc.update(
                """
                INSERT INTO mail_messages (id, tenant_id, submittal_id, direction, route, body_text, at, created_by_user_id,
                       proposal_status)
                VALUES (:id, :t, :s, 'INBOUND', 'CALL', :b, now(), :u, 'NONE')
                """,
                new MapSqlParameterSource("id", id).addValue("t", tenant).addValue("s", submittalId).addValue("b", text)
                        .addValue("u", actor));
        return one(tenant, id, false);
    }

    public record DecisionView(
            UUID id, UUID submittalId, String decision, String passReason, String channel, Instant receivedAt,
            Instant capturedAt, boolean wrongMatch, UUID mailMessageId) {}

    /** One click for a decision heard by phone or off-thread. Every open reply and call on the submittal is resolved by it. */
    @Transactional
    public DecisionView logDecision(UUID submittalId, Decision decision, PassReason reason, String note, Channel channel,
                                    Instant receivedAt, UUID actor) {
        UUID tenant = TenantContext.requireTenant();
        if (actor == null) throw MailErrors.invalid("A person must log a decision");
        if (channel != Channel.phone && channel != Channel.other) throw MailErrors.invalid("Log a phone or other decision here");
        Instant now = Instant.now();
        Instant when = receivedAt == null ? now : receivedAt;
        if (when.isAfter(now.plusSeconds(60)) || when.isBefore(now.minus(Duration.ofDays(30)))) {
            throw MailErrors.invalid("When the client decided must be in the last 30 days");
        }
        UUID id = decisions.apply(submittalId, decision, reason, note, channel, when, null, actor, senders.zoneOf(tenant, actor));
        return decision(tenant, id);
    }

    @Transactional(readOnly = true)
    public List<DecisionView> decisions(UUID submittalId) {
        UUID tenant = TenantContext.requireTenant();
        return jdbc.query(DECISION + " AND submittal_id = :s ORDER BY captured_at DESC",
                new MapSqlParameterSource("t", tenant).addValue("s", submittalId), InboundMailService::decision);
    }

    /** The recruiter says a decision was matched to the wrong submittal. The reply goes back to the list to reassign. */
    @Transactional
    public DecisionView wrongMatch(UUID decisionId, String note, UUID actor) {
        UUID tenant = TenantContext.requireTenant();
        if (actor == null) throw MailErrors.invalid("A person must correct a decision");
        decision(tenant, decisionId);
        // Locks the submittal, then the decision; restores the submittal, drops the step, archives the draft.
        UUID mailId = decisions.revert(decisionId, actor).mailMessageId();
        String n = note == null || note.isBlank() ? null : note.strip();
        if (n != null && n.length() > SubmittalService.MAX_NOTE) n = n.substring(0, SubmittalService.MAX_NOTE);
        if (n != null) {
            jdbc.update("UPDATE submittal_decisions SET note = :n WHERE tenant_id = :t AND id = :id",
                    new MapSqlParameterSource("t", tenant).addValue("id", decisionId).addValue("n", n));
        }
        if (mailId != null) {
            MapSqlParameterSource q = new MapSqlParameterSource("t", tenant).addValue("id", mailId);
            jdbc.queryForList("SELECT id FROM mail_messages WHERE tenant_id = :t AND id = :id FOR UPDATE", q, UUID.class);
            jdbc.update(
                    """
                    UPDATE mail_messages SET resolution = NULL, resolved_at = NULL, resolved_by_user_id = NULL,
                           submittal_id = NULL, thread_id = NULL, reassigned = true
                     WHERE tenant_id = :t AND id = :id
                    """, q);
        }
        return decision(tenant, decisionId);
    }

    private static final String DECISION = """
            SELECT id, submittal_id, decision, pass_reason, channel, received_at, captured_at, wrong_match, mail_message_id
              FROM submittal_decisions WHERE tenant_id = :t
            """;

    private DecisionView decision(UUID tenant, UUID id) {
        return jdbc.query(DECISION + " AND id = :id", new MapSqlParameterSource("t", tenant).addValue("id", id),
                        InboundMailService::decision)
                .stream().findFirst()
                .orElseThrow(() -> MailErrors.notFound(ApplicationErrorCodes.MAIL_NOT_FOUND, "Decision not found"));
    }

    private static DecisionView decision(ResultSet rs, int n) throws SQLException {
        return new DecisionView(rs.getObject("id", UUID.class), rs.getObject("submittal_id", UUID.class),
                rs.getString("decision"), rs.getString("pass_reason"), rs.getString("channel"),
                rs.getTimestamp("received_at").toInstant(), rs.getTimestamp("captured_at").toInstant(),
                rs.getBoolean("wrong_match"), rs.getObject("mail_message_id", UUID.class));
    }

    /**
     * Submittals that must not be chased or paused: an unresolved reply or call newer than the last
     * thing sent for it (on the submittal, or from its client contact's address), or a decision
     * recorded since then.
     */
    @Transactional(readOnly = true)
    public Set<UUID> replyWaiting(Collection<UUID> submittalIds) {
        return holds.waiting(TenantContext.requireTenant(), submittalIds);
    }

    public record Waiting(int repliesWaiting, List<UUID> submittalIds, int failedSends) {}

    /** For Today and My desk: replies and calls still waiting on a person, and the open submittals they hold. */
    @Transactional(readOnly = true)
    public Waiting waiting() {
        UUID tenant = TenantContext.requireTenant();
        Integer open = jdbc.queryForObject(
                """
                SELECT count(*) FROM mail_messages
                 WHERE tenant_id = :t AND direction = 'INBOUND' AND resolution IS NULL AND NOT auto_submitted AND NOT bounce
                """, new MapSqlParameterSource("t", tenant), Integer.class);
        List<UUID> live = jdbc.queryForList(
                """
                SELECT id FROM submittals WHERE tenant_id = :t AND status IN ('CLIENT_REVIEWING', 'INTERVIEW', 'OFFER')
                 ORDER BY updated_at DESC LIMIT 1000
                """, new MapSqlParameterSource("t", tenant), UUID.class);
        return new Waiting(open == null ? 0 : open, List.copyOf(holds.waiting(tenant, live)),
                deliveries(tenant, live).values().stream().filter(d -> "FAILED".equals(d) || "BOUNCED".equals(d))
                        .mapToInt(d -> 1).sum());
    }

    /** The state of the newest email Insyght sent for each submittal: SENDING, SENT, FAILED or BOUNCED. */
    @Transactional(readOnly = true)
    public Map<UUID, String> deliveries(Collection<UUID> submittalIds) {
        return deliveries(TenantContext.requireTenant(), submittalIds);
    }

    private Map<UUID, String> deliveries(UUID tenant, Collection<UUID> submittalIds) {
        Map<UUID, String> out = new LinkedHashMap<>();
        if (submittalIds == null || submittalIds.isEmpty()) return out;
        jdbc.query(
                """
                SELECT DISTINCT ON (submittal_id) submittal_id, delivery_status FROM mail_messages
                 WHERE tenant_id = :t AND submittal_id IN (:ids) AND direction = 'OUTBOUND' AND route = 'OUTBOUND'
                 ORDER BY submittal_id, at DESC
                """, new MapSqlParameterSource("t", tenant).addValue("ids", submittalIds),
                rs -> {
                    out.put(rs.getObject("submittal_id", UUID.class), deliveryWord(rs.getString("delivery_status")));
                });
        return out;
    }

    static String deliveryWord(String status) {
        return status == null || "QUEUED".equals(status) ? "SENDING" : status;
    }

    /**
     * An allowlist. A DMARC failure is "failed" whatever else is claimed. No warning only when DMARC
     * passed, or an SPF or DKIM pass was aligned with the From domain. Any other known failure is
     * "failed"; everything else (neutral, temperror, none, a pass that is not aligned, no results)
     * is "unverified".
     */
    static String authWarning(Map<String, Object> auth) {
        if (auth == null) return "unverified";
        String spf = lower(auth.get("spf"));
        String dkim = lower(auth.get("dkim"));
        String dmarc = lower(auth.get("dmarc"));
        if (DMARC_BAD.contains(dmarc)) return "failed";
        boolean aligned = Boolean.TRUE.equals(auth.get("aligned")) && ("pass".equals(spf) || "pass".equals(dkim));
        if ("pass".equals(dmarc) || aligned) return null;
        if (DKIM_BAD.contains(dkim) || SPF_BAD.contains(spf)) return "failed";
        return "unverified";
    }

    /**
     * A reply matched to a thread (by token or by In-Reply-To) must come from the address the
     * submittal went to; otherwise anyone holding the token could record a decision. A different or
     * missing address is "different_sender": full review and an acknowledgement. "failed" and
     * "unverified" take precedence.
     */
    static String senderWarning(String auth, boolean onThread, String threadEmail, String fromAddress) {
        if (auth != null || !onThread) return auth;
        String from = DomainNames.address(fromAddress);
        String sent = DomainNames.address(threadEmail);
        return from == null || sent == null || !from.equals(sent) ? "different_sender" : null;
    }

    private static String lower(Object s) {
        return s == null ? "" : String.valueOf(s).toLowerCase(Locale.ROOT).strip();
    }

    @SuppressWarnings("unchecked")
    private InboundView view(ResultSet rs, int n) throws SQLException {
        Map<String, Object> auth = null;
        String rawAuth = rs.getString("auth");
        if (rawAuth != null && !"null".equals(rawAuth)) {
            try {
                Map<String, Object> m = json.readValue(rawAuth, Map.class);
                auth = new LinkedHashMap<>();
                for (String k : List.of("spf", "dkim", "dmarc")) auth.put(k, m.get(k) == null ? "none" : String.valueOf(m.get(k)));
                auth.put("aligned", Boolean.TRUE.equals(m.get("aligned")));
            } catch (Exception e) {
                auth = null;
            }
        }
        String route = rs.getString("route");
        String ps = rs.getString("proposal_status");
        if ("PENDING".equals(ps) && ("FAILED".equals(rs.getString("artifact_status"))
                || rs.getTimestamp("at").toInstant().isBefore(Instant.now().minus(PROPOSAL_TIMEOUT)))) {
            ps = "FAILED";
        }
        Proposal p = "READY".equals(ps) ? new Proposal(rs.getString("proposal_decision"), rs.getString("proposal_reason"),
                rs.getBigDecimal("proposal_confidence") == null ? 0 : rs.getBigDecimal("proposal_confidence").doubleValue(),
                rs.getString("proposal_span")) : null;
        boolean auto = rs.getBoolean("auto_submitted");
        boolean bounce = rs.getBoolean("bounce");
        // A logged call is the recruiter's own record: there is no sender to authenticate.
        String warning = "CALL".equals(route) ? null
                : senderWarning(authWarning(auth), rs.getObject("thread_id") != null, rs.getString("thread_email"),
                        rs.getString("from_address"));
        // Taken off its thread by a wrong-match correction: the sender can no longer be checked against it.
        if (warning == null && !"CALL".equals(route) && rs.getBoolean("reassigned")) warning = "different_sender";
        String resolution = rs.getString("resolution");
        Timestamp headerDate = rs.getTimestamp("header_date");
        Instant at = rs.getTimestamp("at").toInstant();
        // Replay guard: a signed reply copied from elsewhere does not name this thread in To/Cc, or is old.
        boolean fresh = rs.getBoolean("addressed_in_header") && headerDate != null
                && Duration.between(headerDate.toInstant(), at).abs().compareTo(Duration.ofDays(14)) <= 0;
        boolean oneClick = "THREAD".equals(route) && rs.getObject("submittal_id") != null && p != null
                && OPEN_SUBMITTAL.contains(String.valueOf(rs.getString("submittal_status")))
                && Set.of("INTERVIEW", "PASS").contains(p.decision()) && p.confidence() >= ONE_CLICK_CONFIDENCE
                && warning == null && resolution == null && !auto && !bounce && !rs.getBoolean("reassigned") && fresh;
        Timestamp resolved = rs.getTimestamp("resolved_at");
        return new InboundView(rs.getObject("id", UUID.class), rs.getObject("thread_id", UUID.class),
                rs.getObject("submittal_id", UUID.class), route, rs.getString("from_address"), rs.getString("from_name"),
                rs.getString("subject"), rs.getString("body_text"), at, auto, bounce,
                "CALL".equals(route) ? null : auth, p, ps == null ? "NONE" : ps, oneClick, warning, resolution,
                resolved == null ? null : resolved.toInstant());
    }

    private String routeOf(UUID tenant, UUID id) {
        return jdbc.queryForObject("SELECT route FROM mail_messages WHERE tenant_id = :t AND id = :id",
                new MapSqlParameterSource("t", tenant).addValue("id", id), String.class);
    }

    static String dedupKey(String messageId, String rawSha256) {
        String basis = messageId != null ? "mid:" + messageId
                : rawSha256 != null && rawSha256.matches("^[0-9a-fA-F]{64}$") ? "raw:" + rawSha256.toLowerCase(Locale.ROOT) : null;
        return basis == null ? null : HexFormat.of().formatHex(SubmittalMailService.sha256(basis.getBytes(StandardCharsets.UTF_8)));
    }

    /**
     * Body text as stored: NUL and other control characters a database or a reader would choke on are
     * dropped (tab, CR and LF stay), so a sender cannot make a reply fail to store.
     */
    static String cleanBody(String v) {
        return v == null ? null : v.replaceAll("[\\x{0}-\\x{8}\\x{B}\\x{C}\\x{E}-\\x{1F}\\x{7F}\\x{FFFE}\\x{FFFF}]", "");
    }

    /** A header value as stored: one line, capped, no control characters. */
    static String header(String v, int max) {
        if (v == null) return null;
        String s = v.replaceAll("[\\r\\n\\t]+", " ").replaceAll("[\\p{Cc}\\x{FFFE}\\x{FFFF}]", "").strip();
        if (s.isEmpty()) return null;
        return s.length() > max ? s.substring(0, max) : s;
    }

    private String toJson(Object o) {
        if (o == null) return null;
        try {
            return json.writeValueAsString(o);
        } catch (Exception e) {
            return null;
        }
    }

    private static Optional<Instant> instant(String s) {
        if (s == null) return Optional.empty();
        try {
            return Optional.of(OffsetDateTime.parse(s).toInstant());
        } catch (RuntimeException e) {
            return Optional.empty();
        }
    }
}
