package com.jobocate.application.mail;

import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.infrastructure.events.AuditRecorder;
import com.jobocate.platform.tenant.TenantContext;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.PrivateKey;
import java.security.spec.PKCS8EncodedKeySpec;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The agency's own sending domain (IATS-273). Insyght makes a DKIM key pair here; the private key
 * is encrypted at rest, bound to its row, and never returned or logged. The agency proves it
 * controls the domain by publishing the DKIM key, the reply subdomain's MX and SPF, and DMARC.
 * Sending is blocked unless every record checks out (VERIFIED), and a domain can be VERIFIED for
 * one firm only.
 */
@Service
public class MailDomainService {

    private static final Logger log = LoggerFactory.getLogger(MailDomainService.class);
    static final String PURPOSE = "agency-mail-dkim";
    static final String REPLY = "reply.";

    private final NamedParameterJdbcTemplate jdbc;
    private final MailSettings settings;
    private final DnsResolver dns;
    private final AuditRecorder audit;
    private final DomainNames names;

    public MailDomainService(NamedParameterJdbcTemplate jdbc, MailSettings settings, DnsResolver dns, AuditRecorder audit) {
        this.jdbc = jdbc;
        this.settings = settings;
        this.dns = dns;
        this.audit = audit;
        this.names = new DomainNames(settings.platformDomains());
    }

    public record DnsRecord(String purpose, String type, String name, String value, Boolean ok) {}

    public record View(
            UUID id, String domain, String replySubdomain, String status, Instant verifiedAt, Instant lastCheckedAt,
            List<DnsRecord> records, boolean sendingEnabled) {}

    /** What signing needs for a VERIFIED domain. Package only: the key never leaves this service's code. */
    record Signing(UUID tenantId, String domain, String replyHost, String selector, PrivateKey key) {}

    record Row(UUID id, UUID tenantId, String domain, String replyHost, String selector, String privateEnc,
               String publicKey, String status, Boolean mxOk, Boolean spfOk, Boolean dkimOk, Boolean dmarcOk,
               Instant verifiedAt, Instant lastCheckedAt) {}

    private static final String COLS = "id, tenant_id, domain, reply_subdomain, dkim_selector, dkim_private_key_enc,"
            + " dkim_public_key, status, mx_ok, spf_ok, dkim_ok, dmarc_ok, verified_at, last_checked_at";

    @Transactional
    public View register(String input, UUID actor) {
        if (!settings.enabled()) throw MailErrors.notConfigured();
        UUID tenant = TenantContext.requireTenant();
        String domain;
        try {
            domain = names.normalise(input);
        } catch (IllegalArgumentException e) {
            throw new com.jobocate.application.domain.ApplicationException(ApplicationErrorCodes.MAIL_DOMAIN_INVALID,
                    org.springframework.http.HttpStatus.BAD_REQUEST, e.getMessage());
        }
        String reply = REPLY + domain;
        if (row(tenant).isPresent()) {
            throw MailErrors.conflict(ApplicationErrorCodes.MAIL_DOMAIN_EXISTS,
                    "Your firm already has a sending domain. Remove it first to use another.");
        }
        // Another firm's verified domain, or a name that collides with another firm's reply host.
        Integer taken = jdbc.queryForObject(
                """
                SELECT count(*) FROM agency_mail_domains
                 WHERE status = 'VERIFIED' AND tenant_id <> :t
                   AND (domain = :d OR reply_subdomain = :d OR domain = :r OR reply_subdomain = :r)
                """, new MapSqlParameterSource("t", tenant).addValue("d", domain).addValue("r", reply), Integer.class);
        if (taken != null && taken > 0) throw taken();
        UUID id = UUID.randomUUID();
        KeyPair pair = rsa();
        String selector = settings.selectorPrefix()
                + DateTimeFormatter.ofPattern("yyyyMM", Locale.ROOT).format(Instant.now().atZone(ZoneOffset.UTC));
        String sealed = box().seal(pair.getPrivate().getEncoded(), bind(tenant, id));
        jdbc.update(
                """
                INSERT INTO agency_mail_domains (id, tenant_id, domain, reply_subdomain, dkim_selector,
                       dkim_private_key_enc, dkim_public_key, created_by_user_id)
                VALUES (:id, :t, :d, :r, :s, :k, :p, :u)
                """,
                new MapSqlParameterSource("id", id).addValue("t", tenant).addValue("d", domain).addValue("r", reply)
                        .addValue("s", selector).addValue("k", sealed)
                        .addValue("p", Base64.getEncoder().encodeToString(pair.getPublic().getEncoded()))
                        .addValue("u", actor));
        audit.record(tenant, "mail_domain.registered", "mail_domain", id, Map.of("domain", domain));
        return view(row(tenant).orElseThrow());
    }

    @Transactional(readOnly = true)
    public Optional<View> current() {
        return row(TenantContext.requireTenant()).map(this::view);
    }

    /** Looks the records up in DNS. All four must be right for VERIFIED; anything less is FAILED. */
    @Transactional
    public View verify(UUID actor) {
        UUID tenant = TenantContext.requireTenant();
        Row r = jdbc.query("SELECT " + COLS + " FROM agency_mail_domains WHERE tenant_id = :t FOR UPDATE",
                        new MapSqlParameterSource("t", tenant), MailDomainService::map)
                .stream().findFirst()
                .orElseThrow(() -> MailErrors.notFound(ApplicationErrorCodes.MAIL_DOMAIN_NOT_FOUND, "Add your domain first"));
        boolean mx = check(() -> dns.mx(r.replyHost()).contains(settings.inboundHost()));
        boolean spf = check(() -> dns.txt(r.replyHost()).stream().anyMatch(t -> spfHas(t, settings.spfMechanism())));
        boolean dkim = check(() -> dns.txt(r.selector() + "._domainkey." + r.domain()).stream()
                .anyMatch(t -> dkimHas(t, r.publicKey())));
        boolean dmarc = check(() -> dns.txt("_dmarc." + r.domain()).stream()
                .anyMatch(t -> t.strip().regionMatches(true, 0, "v=DMARC1", 0, 8)));
        boolean ok = mx && spf && dkim && dmarc;
        MapSqlParameterSource p = new MapSqlParameterSource("id", r.id()).addValue("t", tenant)
                .addValue("mx", mx).addValue("spf", spf).addValue("dkim", dkim).addValue("dmarc", dmarc)
                .addValue("st", ok ? "VERIFIED" : "FAILED");
        try {
            jdbc.update(
                    """
                    UPDATE agency_mail_domains SET mx_ok = :mx, spf_ok = :spf, dkim_ok = :dkim, dmarc_ok = :dmarc,
                           status = :st, last_checked_at = now(), updated_at = now(),
                           verified_at = CASE WHEN :st = 'VERIFIED' THEN coalesce(verified_at, now()) ELSE NULL END
                     WHERE id = :id AND tenant_id = :t
                    """, p);
        } catch (DuplicateKeyException e) {
            // Another firm verified this domain or reply host first.
            throw taken();
        }
        audit.record(tenant, ok ? "mail_domain.verified" : "mail_domain.check_failed", "mail_domain", r.id(),
                Map.of("mx", mx, "spf", spf, "dkim", dkim, "dmarc", dmarc));
        return view(row(tenant).orElseThrow());
    }

    @Transactional
    public void delete() {
        UUID tenant = TenantContext.requireTenant();
        Optional<Row> r = row(tenant);
        if (r.isEmpty()) return;
        jdbc.update("DELETE FROM agency_mail_domains WHERE tenant_id = :t", new MapSqlParameterSource("t", tenant));
        // A copy address was checked against this domain; it is not valid for the next one.
        jdbc.update("UPDATE agency_mail_senders SET copy_to = NULL, updated_at = now() WHERE tenant_id = :t",
                new MapSqlParameterSource("t", tenant));
        audit.record(tenant, "mail_domain.removed", "mail_domain", r.get().id(), Map.of("domain", r.get().domain()));
    }

    /** The firm's domain when it may send; otherwise 409, so nothing goes out unverified. */
    Signing requireVerified(UUID tenant) {
        if (!settings.enabled()) throw MailErrors.notConfigured();
        Row r = row(tenant).filter(x -> "VERIFIED".equals(x.status())).orElseThrow(() -> MailErrors.conflict(
                ApplicationErrorCodes.MAIL_DOMAIN_NOT_VERIFIED,
                "Verify your sending domain in Settings before sending from Insyght."));
        try {
            byte[] der = box().open(r.privateEnc(), bind(tenant, r.id()));
            PrivateKey key = KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(der));
            return new Signing(tenant, r.domain(), r.replyHost(), r.selector(), key);
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            log.error("DKIM key for tenant {} could not be opened; is JOBOCATE_MAIL_KEY the one it was made with?", tenant);
            throw MailErrors.notConfigured();
        }
    }

    /** The VERIFIED domain whose reply host is {@code host}: the only way inbound mail finds a tenant. */
    Optional<Row> verifiedByReplyHost(String host) {
        return jdbc.query("SELECT " + COLS + " FROM agency_mail_domains WHERE reply_subdomain = :h AND status = 'VERIFIED'",
                new MapSqlParameterSource("h", host), MailDomainService::map).stream().findFirst();
    }

    Optional<Row> row(UUID tenant) {
        return jdbc.query("SELECT " + COLS + " FROM agency_mail_domains WHERE tenant_id = :t",
                new MapSqlParameterSource("t", tenant), MailDomainService::map).stream().findFirst();
    }

    private View view(Row r) {
        List<DnsRecord> records = new ArrayList<>();
        records.add(new DnsRecord("MX", "MX", r.replyHost(), "10 " + settings.inboundHost(), r.mxOk()));
        records.add(new DnsRecord("SPF", "TXT", r.replyHost(), "v=spf1 " + settings.spfMechanism() + " -all", r.spfOk()));
        records.add(new DnsRecord("DKIM", "TXT", r.selector() + "._domainkey." + r.domain(),
                "v=DKIM1; k=rsa; p=" + r.publicKey(), r.dkimOk()));
        records.add(new DnsRecord("DMARC", "TXT", "_dmarc." + r.domain(), "v=DMARC1; p=quarantine; adkim=r; aspf=r", r.dmarcOk()));
        return new View(r.id(), r.domain(), r.replyHost(), r.status(), r.verifiedAt(), r.lastCheckedAt(), records,
                "VERIFIED".equals(r.status()) && settings.enabled());
    }

    static boolean spfHas(String txt, String mechanism) {
        String t = txt.strip();
        if (!t.regionMatches(true, 0, "v=spf1", 0, 6)) return false;
        for (String term : t.split("\\s+")) if (term.equalsIgnoreCase(mechanism)) return true;
        return false;
    }

    static boolean dkimHas(String txt, String publicKey) {
        String t = txt.replaceAll("\\s+", "");
        for (String tag : t.split(";")) {
            if (tag.startsWith("p=") && tag.substring(2).equals(publicKey)) return true;
        }
        return false;
    }

    private interface Check {
        boolean run() throws DnsResolver.DnsException;
    }

    private static boolean check(Check c) {
        try {
            return c.run();
        } catch (DnsResolver.DnsException e) {
            return false;
        }
    }

    private SecretBox box() {
        return settings.box(PURPOSE);
    }

    private static String bind(UUID tenant, UUID id) {
        return tenant + "|" + id;
    }

    private static KeyPair rsa() {
        try {
            KeyPairGenerator g = KeyPairGenerator.getInstance("RSA");
            g.initialize(2048);
            return g.generateKeyPair();
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    private static com.jobocate.application.domain.ApplicationException taken() {
        return MailErrors.conflict(ApplicationErrorCodes.MAIL_DOMAIN_TAKEN,
                "That domain is already in use by another firm on Insyght. Contact support if it is yours.");
    }

    private static Row map(ResultSet rs, int n) throws SQLException {
        return new Row(rs.getObject("id", UUID.class), rs.getObject("tenant_id", UUID.class), rs.getString("domain"),
                rs.getString("reply_subdomain"), rs.getString("dkim_selector"), rs.getString("dkim_private_key_enc"),
                rs.getString("dkim_public_key"), rs.getString("status"), (Boolean) rs.getObject("mx_ok"),
                (Boolean) rs.getObject("spf_ok"), (Boolean) rs.getObject("dkim_ok"), (Boolean) rs.getObject("dmarc_ok"),
                ts(rs.getTimestamp("verified_at")), ts(rs.getTimestamp("last_checked_at")));
    }

    static Instant ts(Timestamp t) {
        return t == null ? null : t.toInstant();
    }

    static byte[] utf8(String s) {
        return s.getBytes(StandardCharsets.UTF_8);
    }
}
