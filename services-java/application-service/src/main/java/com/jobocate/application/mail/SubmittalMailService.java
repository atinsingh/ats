package com.jobocate.application.mail;

import com.jobocate.application.application.SubmittalService;
import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import com.jobocate.application.infrastructure.events.AuditRecorder;
import com.jobocate.application.infrastructure.persistence.ApplicationJpaRepository;
import com.jobocate.application.infrastructure.persistence.SubmittalEntity;
import com.jobocate.application.infrastructure.persistence.SubmittalEntity.SubmittalStatus;
import com.jobocate.platform.tenant.TenantContext;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Sends a submittal from Insyght (IATS-273), From the recruiter's address on the agency's reply
 * subdomain, with a Reply-To that names this thread ({@code s-<token>@reply.<domain>}), the CV
 * attached, and a DKIM signature aligned to the agency's domain. Only what the recruiter approved
 * in the preview can be sent: the preview returns an approval token over the exact message, and
 * send rebuilds the message and refuses any difference. The recruiter's own mailbox gets a no-reply
 * copy (no Reply-To, a "reply in Insyght" link) so a reply never starts a side thread. Every later
 * recruiter reply on the thread is sent from Insyght too.
 */
@Service
public class SubmittalMailService {

    private static final Logger log = LoggerFactory.getLogger(SubmittalMailService.class);
    private static final SecureRandom RANDOM = new SecureRandom();
    static final Duration APPROVAL_TTL = Duration.ofMinutes(15);
    static final int MAX_SUBJECT = 200;
    static final int MAX_BODY = 20_000;
    static final int MAX_NAME = 120;
    static final String NO_REPLY = "no-reply";
    static final String BOUNCES = "bounces";
    static final String THREAD_TOKEN = "mail-thread-token";

    private final NamedParameterJdbcTemplate jdbc;
    private final MailSettings settings;
    private final MailDomainService domains;
    private final MailSenderService senders;
    private final SubmittalService submittals;
    private final ApplicationJpaRepository applications;
    private final ResumeFiles resumes;
    private final MailDelivery delivery;
    private final Verp verp;
    private final AuditRecorder audit;

    public SubmittalMailService(
            NamedParameterJdbcTemplate jdbc,
            MailSettings settings,
            MailDomainService domains,
            MailSenderService senders,
            SubmittalService submittals,
            ApplicationJpaRepository applications,
            ResumeFiles resumes,
            MailDelivery delivery,
            Verp verp,
            AuditRecorder audit) {
        this.jdbc = jdbc;
        this.settings = settings;
        this.domains = domains;
        this.senders = senders;
        this.submittals = submittals;
        this.applications = applications;
        this.resumes = resumes;
        this.delivery = delivery;
        this.verp = verp;
        this.audit = audit;
    }

    public record MailRequest(String toEmail, String toName, String subject, String body, boolean attachCv) {}

    public record AttachmentInfo(String filename, long sizeBytes) {}

    public record Preview(
            String from, String to, String replyTo, String subject, String body, AttachmentInfo attachment, String copyTo,
            String approvalToken) {}

    /** {@code delivery}: QUEUED until the relay accepts it after the record is committed (MailDelivery). */
    public record Sent(UUID threadId, String messageId, Instant sentAt, String delivery) {}

    /** {@code deliveryStatus}: SENDING, SENT, FAILED or BOUNCED for what Insyght sent; null for replies. */
    public record MessageView(UUID id, String direction, String fromAddress, String subject, String bodyText, Instant at,
                              String deliveryStatus) {}

    public record ThreadView(
            UUID id, UUID submittalId, String clientEmail, String clientName, String subject, String replyAddress,
            Instant createdAt, Instant lastOutboundAt, List<MessageView> messages) {}

    /** Everything a send needs, checked; built the same way for preview and for send. */
    private record Prepared(
            UUID tenant, UUID user, SubmittalEntity submittal, MailDomainService.Signing signing,
            MailSenderService.Sender sender, String to, String toName, String subject, String body,
            ResumeFiles.ResumeFile cv, String cvHash, String copyTo) {}

    @Transactional(readOnly = true)
    public Preview preview(UUID submittalId, MailRequest r, UUID user) {
        Prepared p = prepare(submittalId, r, user);
        long expires = Instant.now().plus(APPROVAL_TTL).getEpochSecond();
        return new Preview(
                from(p), p.to(), "s-…@" + p.signing().replyHost() + " (made when you send)", p.subject(), p.body(),
                p.cv() == null ? null : new AttachmentInfo(p.cv().filename(), p.cv().content().length),
                p.copyTo(), approval(p, expires));
    }

    @Transactional
    public Sent send(UUID submittalId, MailRequest r, String approvalToken, UUID user) {
        Prepared p = prepare(submittalId, r, user);
        checkApproval(p, approvalToken);
        // Each approval sends once: a second send of the same preview is refused.
        try {
            jdbc.update("INSERT INTO mail_send_approvals (mac_hash, tenant_id) VALUES (:h, :t)",
                    new MapSqlParameterSource("h", hash(approvalToken)).addValue("t", p.tenant()));
        } catch (DuplicateKeyException e) {
            throw MailErrors.conflict(ApplicationErrorCodes.MAIL_PREVIEW_USED, "This preview was already sent. Preview it again to send another.");
        }
        // One send at a time per submittal; approving the preview is the person's approval to submit.
        jdbc.queryForList("SELECT id FROM submittals WHERE tenant_id = :t AND id = :s FOR UPDATE",
                new MapSqlParameterSource("t", p.tenant()).addValue("s", submittalId), UUID.class);
        if (submittals.get(submittalId).getStatus() == SubmittalStatus.AWAITING_APPROVAL) {
            submittals.approve(submittalId, user);
        }
        String token = token();
        UUID threadId = UUID.randomUUID();
        String replyTo = "s-" + token + "@" + p.signing().replyHost();
        Instant now = Instant.now();
        jdbc.update(
                """
                INSERT INTO mail_threads (id, tenant_id, submittal_id, token_hash, token_enc, sender_user_id, client_email,
                       client_name, subject, last_outbound_at)
                VALUES (:id, :t, :s, :h, :k, :u, :e, :n, :subj, :at)
                """,
                new MapSqlParameterSource("id", threadId).addValue("t", p.tenant()).addValue("s", submittalId)
                        .addValue("h", hash(token))
                        .addValue("k", box().seal(token.getBytes(StandardCharsets.UTF_8), p.tenant() + "|" + threadId))
                        .addValue("u", user).addValue("e", p.to()).addValue("n", p.toName())
                        .addValue("subj", p.subject()).addValue("at", Timestamp.from(now)));
        String messageId = messageId(p.signing());
        MailComposer.Attachment file = p.cv() == null ? null
                : new MailComposer.Attachment(p.cv().filename(), p.cv().contentType(), p.cv().content());
        byte[] raw = MailComposer.compose(new MailComposer.Outgoing(
                p.sender().address(), p.sender().displayName(), p.to(), p.toName(), replyTo, p.subject(), p.body(),
                messageId, null, List.of(), Map.of(), file));
        UUID row = record(p.tenant(), threadId, submittalId, "OUTBOUND", messageId, null, null, p.sender().address(), p.to(),
                p.subject(), p.body(), now, user);
        queue(p.signing(), row, raw, List.of(p.to()), false);
        copy(p, row);
        audit.record(p.tenant(), "submittal.sent_from_insyght", "submittal", submittalId,
                Map.of("thread", threadId.toString(), "cv", p.cv() != null));
        return new Sent(threadId, messageId, now, "QUEUED");
    }

    /** A recruiter's reply on a live thread, from Insyght, on the same Reply-To token. */
    @Transactional
    public Sent reply(UUID threadId, String body, UUID user) {
        UUID tenant = TenantContext.requireTenant();
        if (user == null) throw MailErrors.invalid("A person must send a reply");
        String text = body == null ? "" : body.strip();
        if (text.isEmpty() || text.length() > MAX_BODY) throw MailErrors.invalid("Write a reply of up to " + MAX_BODY + " characters");
        Map<String, Object> t = jdbc.queryForList(
                        "SELECT * FROM mail_threads WHERE tenant_id = :t AND id = :id FOR UPDATE",
                        new MapSqlParameterSource("t", tenant).addValue("id", threadId))
                .stream().findFirst()
                .orElseThrow(() -> MailErrors.notFound(ApplicationErrorCodes.MAIL_NOT_FOUND, "Thread not found"));
        MailDomainService.Signing signing = domains.requireVerified(tenant);
        MailSenderService.Sender sender = senders.find(tenant, user).filter(s -> s.address() != null).orElseThrow(SubmittalMailService::noSender);
        UUID submittalId = (UUID) t.get("submittal_id");
        submittals.get(submittalId); // still there, in this tenant
        List<String> ids = jdbc.queryForList(
                "SELECT message_id FROM mail_messages WHERE tenant_id = :t AND thread_id = :th AND message_id IS NOT NULL ORDER BY at",
                new MapSqlParameterSource("t", tenant).addValue("th", threadId), String.class);
        List<String> refs = ids.size() > 20 ? ids.subList(ids.size() - 20, ids.size()) : ids;
        String last = refs.isEmpty() ? null : refs.get(refs.size() - 1);
        String subject = (String) t.get("subject");
        subject = subject == null ? "Re: your candidate" : subject.regionMatches(true, 0, "re:", 0, 3) ? subject : "Re: " + subject;
        String to = (String) t.get("client_email");
        if (to == null) {
            throw MailErrors.conflict(ApplicationErrorCodes.SUBMITTAL_INVALID_STATE,
                    "This thread is past retention. Send a new email from the submittal.");
        }
        String replyTo;
        try {
            replyTo = "s-" + new String(box().open((String) t.get("token_enc"), tenant + "|" + threadId), StandardCharsets.UTF_8)
                    + "@" + signing.replyHost();
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            throw MailErrors.notConfigured();
        }
        String messageId = messageId(signing);
        byte[] raw = MailComposer.compose(new MailComposer.Outgoing(
                sender.address(), sender.displayName(), to, (String) t.get("client_name"), replyTo, subject, text,
                messageId, last, refs, Map.of(), null));
        Instant now = Instant.now();
        UUID row = record(tenant, threadId, submittalId, "OUTBOUND", messageId, last, String.join(" ", refs), sender.address(), to,
                subject, text, now, user);
        queue(signing, row, raw, List.of(to), false);
        jdbc.update("UPDATE mail_threads SET last_outbound_at = :at WHERE tenant_id = :t AND id = :id",
                new MapSqlParameterSource("t", tenant).addValue("id", threadId).addValue("at", Timestamp.from(now)));
        audit.record(tenant, "mail_thread.replied", "submittal", submittalId, Map.of("thread", threadId.toString()));
        return new Sent(threadId, messageId, now, "QUEUED");
    }

    @Transactional(readOnly = true)
    public List<ThreadView> threads(UUID submittalId) {
        UUID tenant = TenantContext.requireTenant();
        submittals.get(submittalId);
        String reply = domains.row(tenant).map(MailDomainService.Row::replyHost).orElse(null);
        MapSqlParameterSource q = new MapSqlParameterSource("t", tenant).addValue("s", submittalId);
        List<ThreadView> out = new ArrayList<>();
        for (Map<String, Object> t : jdbc.queryForList(
                "SELECT * FROM mail_threads WHERE tenant_id = :t AND submittal_id = :s ORDER BY created_at DESC", q)) {
            UUID id = (UUID) t.get("id");
            List<MessageView> messages = jdbc.query(
                    """
                    SELECT id, direction, from_address, subject, body_text, at, delivery_status FROM mail_messages
                     WHERE tenant_id = :t AND thread_id = :th AND route <> 'COPY' ORDER BY at
                    """,
                    new MapSqlParameterSource("t", tenant).addValue("th", id),
                    (rs, n) -> new MessageView(rs.getObject("id", UUID.class), rs.getString("direction"),
                            rs.getString("from_address"), rs.getString("subject"), rs.getString("body_text"),
                            rs.getTimestamp("at").toInstant(),
                            "OUTBOUND".equals(rs.getString("direction")) ? InboundMailService.deliveryWord(rs.getString("delivery_status")) : null));
            out.add(new ThreadView(id, submittalId, (String) t.get("client_email"), (String) t.get("client_name"),
                    (String) t.get("subject"), reply == null ? null : "s-…@" + reply,
                    ((Timestamp) t.get("created_at")).toInstant(), ((Timestamp) t.get("last_outbound_at")).toInstant(),
                    messages));
        }
        return out;
    }

    private Prepared prepare(UUID submittalId, MailRequest r, UUID user) {
        UUID tenant = TenantContext.requireTenant();
        if (user == null) throw MailErrors.invalid("A person must approve and send a submittal");
        if (r == null) throw MailErrors.invalid("Missing the email");
        MailDomainService.Signing signing = domains.requireVerified(tenant);
        MailSenderService.Sender sender = senders.find(tenant, user).filter(s -> s.address() != null).orElseThrow(SubmittalMailService::noSender);
        SubmittalEntity s = submittals.get(submittalId);
        if (s.getStatus() != SubmittalStatus.AWAITING_APPROVAL && !SubmittalStatus.OPEN.contains(s.getStatus())) {
            throw MailErrors.conflict(ApplicationErrorCodes.SUBMITTAL_INVALID_STATE, "This submittal is closed");
        }
        String to = DomainNames.address(r.toEmail());
        if (to == null) throw MailErrors.invalid("Enter the client's email address");
        if (DomainNames.onDomain(to, signing.replyHost())) throw MailErrors.invalid("That address is Insyght's own reply address");
        String toName = clean(r.toName(), MAX_NAME, "The client's name");
        String subject = clean(r.subject(), MAX_SUBJECT, "The subject");
        if (subject == null) throw MailErrors.invalid("Add a subject");
        String body = r.body() == null ? "" : MailComposer.crlf(r.body().strip());
        if (body.isEmpty() || body.length() > MAX_BODY) throw MailErrors.invalid("Write the email, up to " + MAX_BODY + " characters");
        ResumeFiles.ResumeFile cv = null;
        String cvHash = "none";
        if (r.attachCv()) {
            UUID resumeId = applications.findByTenantIdAndId(tenant, s.getApplicationId()).map(a -> a.getResumeIdUsed()).orElse(null);
            cv = resumes.get(tenant, s.getCandidateProfileId(), resumeId).orElseThrow(() -> MailErrors.conflict(
                    ApplicationErrorCodes.VALIDATION_FAILED, "This person has no CV on record. Send without it, or add one."));
            cv = new ResumeFiles.ResumeFile(safeFilename(cv.filename()), safeType(cv.contentType()), cv.content());
            cvHash = HexFormat.of().formatHex(sha256(cv.content()));
        }
        // The copy goes only to the agency's own mailbox on the domain verified now, never a stale one.
        String copyTo = sender.copyTo() != null && DomainNames.onDomain(sender.copyTo(), signing.domain())
                && !DomainNames.onDomain(sender.copyTo(), signing.replyHost()) ? sender.copyTo() : null;
        return new Prepared(tenant, user, s, signing, sender, to, toName, subject, body, cv, cvHash, copyTo);
    }

    private String approval(Prepared p, long expires) {
        return expires + "." + Base64.getUrlEncoder().withoutPadding().encodeToString(mac(p, expires));
    }

    private void checkApproval(Prepared p, String token) {
        boolean ok = false;
        if (token != null && token.length() < 200) {
            int dot = token.indexOf('.');
            try {
                long expires = Long.parseLong(token.substring(0, Math.max(dot, 0)));
                byte[] given = Base64.getUrlDecoder().decode(token.substring(dot + 1));
                ok = Instant.now().getEpochSecond() <= expires && MessageDigest.isEqual(given, mac(p, expires));
            } catch (RuntimeException e) {
                ok = false;
            }
        }
        if (!ok) {
            throw MailErrors.conflict(ApplicationErrorCodes.MAIL_PREVIEW_MISMATCH,
                    "The email changed after the preview, or the preview expired. Preview it again.");
        }
    }

    private byte[] mac(Prepared p, long expires) {
        try {
            Mac m = Mac.getInstance("HmacSHA256");
            Mac derive = Mac.getInstance("HmacSHA256");
            derive.init(new SecretKeySpec(settings.key(), "HmacSHA256"));
            m.init(new SecretKeySpec(derive.doFinal("submittal-mail-approval".getBytes(StandardCharsets.UTF_8)), "HmacSHA256"));
            for (String part : List.of(p.tenant().toString(), p.user().toString(), p.submittal().getId().toString(), p.to(),
                    String.valueOf(p.toName()), p.subject(), p.body(), p.cvHash(), String.valueOf(p.sender().address()),
                    String.valueOf(p.copyTo()),
                    String.valueOf(expires))) {
                byte[] b = part.getBytes(StandardCharsets.UTF_8);
                m.update(java.nio.ByteBuffer.allocate(4).putInt(b.length).array());
                m.update(b);
            }
            return m.doFinal();
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    /** The recruiter's own mailbox gets a no-reply copy: no Reply-To, and From an address that refuses mail. */
    private void copy(Prepared p, UUID originalRow) {
        if (p.copyTo() == null) return;
        String link = settings.appUrl().isBlank() ? "" : "\r\nReply in Insyght: " + settings.appUrl() + "/recruiter/submittals/replies\r\n";
        String text = "This is your copy of the email Insyght sent to " + p.to() + ". The client's reply comes to Insyght;"
                + " please answer it there, not from this copy." + link + "\r\n-----\r\n" + p.body()
                + (p.cv() == null ? "" : "\r\n\r\n[Attached: " + p.cv().filename() + "]");
        String id = messageId(p.signing());
        try {
            byte[] raw = MailComposer.compose(new MailComposer.Outgoing(
                    NO_REPLY + "@" + p.signing().replyHost(), "Insyght copy", p.copyTo(), p.sender().displayName(),
                    null, "Copy: " + p.subject(), text, id, null, List.of(),
                    orderedHeaders("Auto-Submitted", "auto-generated", "X-Auto-Response-Suppress", "All"), null));
            queue(p.signing(), originalRow, raw, List.of(p.copyTo()), true);
        } catch (IllegalArgumentException e) {
            // The client's copy is queued; a copy that cannot be built is logged, not a failed send.
            log.warn("no-reply copy for {} was not queued: {}", originalRow, e.getClass().getSimpleName());
        }
    }

    /** Signs now, sends after commit (MailDelivery): never mail out with no record, never twice. */
    private void queue(MailDomainService.Signing signing, UUID messageRow, byte[] raw, List<String> to, boolean copy) {
        byte[] signed = DkimSigner.sign(raw, signing.domain(), signing.selector(), signing.key(), Instant.now());
        delivery.queue(signing.tenantId(), messageRow,
                BOUNCES + "+" + verp.token(signing.tenantId(), messageRow, copy) + "@" + signing.replyHost(), to, signed, copy);
    }

    private UUID record(UUID tenant, UUID threadId, UUID submittalId, String route, String messageId, String inReplyTo,
                        String refs, String from, String to, String subject, String body, Instant at, UUID user) {
        UUID id = UUID.randomUUID();
        jdbc.update(
                """
                INSERT INTO mail_messages (id, tenant_id, thread_id, submittal_id, direction, route, message_id, in_reply_to,
                       references_ids, from_address, to_addresses, subject, body_text, at, created_by_user_id, proposal_status,
                       delivery_status)
                VALUES (:id, :t, :th, :s, 'OUTBOUND', :r, :m, :irt, :refs, :f, :to, :subj, :b, :at, :u, 'NONE', 'QUEUED')
                """,
                new MapSqlParameterSource("id", id).addValue("t", tenant).addValue("th", threadId)
                        .addValue("s", submittalId).addValue("r", route).addValue("m", messageId).addValue("irt", inReplyTo)
                        .addValue("refs", refs).addValue("f", from).addValue("to", to).addValue("subj", subject)
                        .addValue("b", body).addValue("at", Timestamp.from(at)).addValue("u", user));
        return id;
    }

    private SecretBox box() {
        return settings.box(THREAD_TOKEN);
    }

    private String from(Prepared p) {
        return p.sender().displayName() + " <" + p.sender().address() + ">";
    }

    private static Map<String, String> orderedHeaders(String... kv) {
        Map<String, String> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put(kv[i], kv[i + 1]);
        return m;
    }

    static String messageId(MailDomainService.Signing s) {
        return "<" + UUID.randomUUID() + "@" + s.replyHost() + ">";
    }

    /** 160 random bits, lower-case base32: the Reply-To token. Only its hash is stored. */
    static String token() {
        byte[] b = new byte[20];
        RANDOM.nextBytes(b);
        String alphabet = "abcdefghijklmnopqrstuvwxyz234567";
        StringBuilder sb = new StringBuilder();
        int buffer = 0;
        int bits = 0;
        for (byte x : b) {
            buffer = (buffer << 8) | (x & 0xff);
            bits += 8;
            while (bits >= 5) {
                sb.append(alphabet.charAt((buffer >> (bits - 5)) & 31));
                bits -= 5;
            }
        }
        return sb.toString();
    }

    static String hash(String token) {
        return HexFormat.of().formatHex(sha256(token.getBytes(StandardCharsets.UTF_8)));
    }

    static byte[] sha256(byte[] b) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(b);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String clean(String value, int max, String what) {
        if (value == null || value.isBlank()) return null;
        String v = value.strip();
        if (v.length() > max || v.chars().anyMatch(c -> c < ' ' || c == 0x7f)) {
            throw MailErrors.invalid(what + " must be one line of up to " + max + " characters");
        }
        return v;
    }

    static String safeFilename(String name) {
        String n = name == null ? "" : name.replaceAll("[^A-Za-z0-9._ -]", "_").strip();
        return n.isEmpty() ? "cv" : n.length() > 120 ? n.substring(n.length() - 120) : n;
    }

    static String safeType(String type) {
        String t = type == null ? "" : type.toLowerCase(Locale.ROOT).split(";")[0].strip();
        return t.matches("^[a-z0-9.+-]+/[a-z0-9.+-]+$") ? t : "application/octet-stream";
    }

    private static ApplicationException noSender() {
        return MailErrors.conflict(ApplicationErrorCodes.MAIL_SENDER_MISSING,
                "Set your sending address in Settings before sending from Insyght.");
    }

    Optional<UUID> threadOf(UUID tenant, String token) {
        return jdbc.queryForList("SELECT id FROM mail_threads WHERE tenant_id = :t AND token_hash = :h",
                new MapSqlParameterSource("t", tenant).addValue("h", hash(token)), UUID.class).stream().findFirst();
    }
}
