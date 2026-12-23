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
    private final MailDelivery delivery;

    public MailDomainService(NamedParameterJdbcTemplate jdbc, MailSettings settings, DnsResolver dns, AuditRecorder audit,
                             MailDelivery delivery) {
        this.delivery = delivery;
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

    /**
     * What one DNS check found, per record. A record whose lookup failed is unknown, not wrong. The
     * check is a definitive failure as soon as one record that was looked up is missing or wrong; it
     * is inconclusive only when every record that is not ok errored.
     */
    record Checked(boolean mx, boolean spf, boolean dkim, boolean dmarc, boolean mxErr, boolean spfErr, boolean dkimErr,
                   boolean dmarcErr) {
        boolean ok() {
            return mx && spf && dkim && dmarc;
        }

        boolean errored() {
            return mxErr || spfErr || dkimErr || dmarcErr;
        }

        boolean definitiveFailure() {
            return (!mx && !mxErr) || (!spf && !spfErr) || (!dkim && !dkimErr) || (!dmarc && !dmarcErr);
        }

        boolean inconclusive() {
            return !ok() && !definitiveFailure();
        }
    }

    private Checked lookup(Row r) {
        boolean[] e = new boolean[4];
        boolean mx = check(() -> dns.mx(r.replyHost()).contains(settings.inboundHost()), e, 0);
        boolean spf = check(() -> dns.txt(r.replyHost()).stream().anyMatch(t -> spfHas(t, settings.spfMechanism())), e, 1);
        boolean dkim = check(() -> dns.txt(r.selector() + "._domainkey." + r.domain()).stream()
                .anyMatch(t -> dkimHas(t, r.publicKey())), e, 2);
        boolean dmarc = check(() -> dns.txt("_dmarc." + r.domain()).stream()
                .anyMatch(t -> t.strip().regionMatches(true, 0, "v=DMARC1", 0, 8)), e, 3);
        return new Checked(mx, spf, dkim, dmarc, e[0], e[1], e[2], e[3]);
    }

    private Row locked(UUID tenant) {
        return jdbc.query("SELECT " + COLS + " FROM agency_mail_domains WHERE tenant_id = :t FOR UPDATE",
                        new MapSqlParameterSource("t", tenant), MailDomainService::map)
                .stream().findFirst()
                .orElseThrow(() -> MailErrors.notFound(ApplicationErrorCodes.MAIL_DOMAIN_NOT_FOUND, "Add your domain first"));
    }

    /**
     * An admin's check. All four records must be right for VERIFIED. A failed lookup never demotes a
     * VERIFIED domain (DNS was not answered, which proves nothing); a definitive failure does.
     */
    @Transactional
    public View verify(UUID actor) {
        UUID tenant = TenantContext.requireTenant();
        Row r = locked(tenant);
        Checked c = lookup(r);
        boolean wasVerified = "VERIFIED".equals(r.status());
        String status = c.ok() ? "VERIFIED" : (c.inconclusive() && wasVerified) ? "VERIFIED" : "FAILED";
        save(r, tenant, c, status, wasVerified && "FAILED".equals(status));
        audit.record(tenant, c.ok() ? "mail_domain.verified" : "mail_domain.check_failed", "mail_domain", r.id(),
                Map.of("mx", c.mx(), "spf", c.spf(), "dkim", c.dkim(), "dmarc", c.dmarc(), "lookupFailed", c.errored(),
                        "definitive", c.definitiveFailure()));
        return view(row(tenant).orElseThrow());
    }

    /**
     * The nightly check (MailDomainReverify). A failed lookup changes nothing. A definitive failure
     * counts once a day; the third demotes the domain. A demoted domain that checks out again is
     * VERIFIED again (unless another firm has verified it meanwhile).
     */
    @Transactional
    public String recheck(UUID tenant) {
        Row r = locked(tenant);
        Checked c = lookup(r);
        MapSqlParameterSource p = new MapSqlParameterSource("id", r.id()).addValue("t", tenant);
        if (c.inconclusive()) {
            jdbc.update("UPDATE agency_mail_domains SET last_checked_at = now() WHERE id = :id AND tenant_id = :t", p);
            // Lookups failing for a week is not a pass either.
            Boolean stale = jdbc.queryForObject(
                    "SELECT coalesce(last_verified_ok_at, verified_at, created_at) < now() - interval '7 days'"
                            + " FROM agency_mail_domains WHERE id = :id AND tenant_id = :t", p, Boolean.class);
            if (Boolean.TRUE.equals(stale) && "VERIFIED".equals(r.status())) {
                save(r, tenant, c, "FAILED", true);
                audit.record(tenant, "mail_domain.demoted", "mail_domain", r.id(), Map.of("reason", "no successful check for 7 days"));
                return "FAILED";
            }
            return r.status();
        }
        if (c.ok()) {
            if (!"VERIFIED".equals(r.status())) {
                try {
                    save(r, tenant, c, "VERIFIED", false);
                } catch (com.jobocate.application.domain.ApplicationException taken) {
                    return r.status();
                }
            }
            jdbc.update("UPDATE agency_mail_domains SET check_failures = 0, last_failure_at = NULL, last_checked_at = now(),"
                    + " last_verified_ok_at = now() WHERE id = :id AND tenant_id = :t", p);
            return "VERIFIED";
        }
        Map<String, Object> f = jdbc.queryForMap(
                "SELECT check_failures, last_failure_at FROM agency_mail_domains WHERE id = :id AND tenant_id = :t", p);
        int failures = ((Number) f.get("check_failures")).intValue();
        java.sql.Timestamp last = (java.sql.Timestamp) f.get("last_failure_at");
        if (last == null || last.toInstant().isBefore(Instant.now().minus(java.time.Duration.ofHours(23)))) {
            failures++;
            jdbc.update("UPDATE agency_mail_domains SET check_failures = :n, last_failure_at = now(), last_checked_at = now()"
                    + " WHERE id = :id AND tenant_id = :t", p.addValue("n", failures));
        }
        if (failures >= DEMOTE_AFTER && "VERIFIED".equals(r.status())) {
            save(r, tenant, c, "FAILED", true);
            audit.record(tenant, "mail_domain.demoted", "mail_domain", r.id(),
                    Map.of("mx", c.mx(), "spf", c.spf(), "dkim", c.dkim(), "dmarc", c.dmarc()));
            return "FAILED";
        }
        return r.status();
    }

    static final int DEMOTE_AFTER = 3;

    private void save(Row r, UUID tenant, Checked c, String status, boolean demoted) {
        MapSqlParameterSource p = new MapSqlParameterSource("id", r.id()).addValue("t", tenant)
                .addValue("mx", c.mx()).addValue("spf", c.spf()).addValue("dkim", c.dkim()).addValue("dmarc", c.dmarc())
                .addValue("st", status).addValue("demoted", demoted).addValue("ok", c.ok());
        try {
            jdbc.update(
                    """
                    UPDATE agency_mail_domains SET mx_ok = :mx, spf_ok = :spf, dkim_ok = :dkim, dmarc_ok = :dmarc,
                           status = :st, last_checked_at = now(), updated_at = now(),
                           verified_at = CASE WHEN :st = 'VERIFIED' THEN coalesce(verified_at, now()) ELSE verified_at END,
                           demoted_at = CASE WHEN :demoted THEN now() WHEN :st = 'VERIFIED' THEN NULL ELSE demoted_at END,
                           check_failures = CASE WHEN :ok THEN 0 ELSE check_failures END,
                           last_verified_ok_at = CASE WHEN :ok THEN now() ELSE last_verified_ok_at END
                     WHERE id = :id AND tenant_id = :t
                    """, p);
        } catch (DuplicateKeyException e) {
            // Another firm verified this domain or reply host first.
            throw taken();
        }
        if (!"VERIFIED".equals(status)) delivery.failPending(tenant, "domain not verified");
    }

    @Transactional
    public void delete() {
        UUID tenant = TenantContext.requireTenant();
        Optional<Row> r = row(tenant);
        if (r.isEmpty()) return;
        jdbc.update("DELETE FROM agency_mail_domains WHERE tenant_id = :t", new MapSqlParameterSource("t", tenant));
        delivery.failPending(tenant, "domain removed");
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

    /**
     * The domain whose reply host is {@code host}: the only way inbound mail finds a tenant. The
     * VERIFIED one when there is one; otherwise one that was verified and then demoted, which still
     * receives replies on its existing threads (InboundMailService checks the route).
     */
    Optional<Row> receivingReplyHost(String host) {
        Optional<Row> verified = jdbc.query(
                "SELECT " + COLS + " FROM agency_mail_domains WHERE reply_subdomain = :h AND status = 'VERIFIED'",
                new MapSqlParameterSource("h", host), MailDomainService::map).stream().findFirst();
        if (verified.isPresent()) return verified;
        return jdbc.query(
                "SELECT " + COLS + " FROM agency_mail_domains WHERE reply_subdomain = :h AND status = 'FAILED'"
                        + " AND demoted_at IS NOT NULL ORDER BY demoted_at DESC LIMIT 1",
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

    private static boolean check(Check c, boolean[] errored, int i) {
        try {
            return c.run();
        } catch (DnsResolver.DnsException e) {
            errored[i] = true;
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
