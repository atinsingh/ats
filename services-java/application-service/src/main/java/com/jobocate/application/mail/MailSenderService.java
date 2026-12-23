package com.jobocate.application.mail;

import com.jobocate.application.application.ShortlistService;
import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.platform.tenant.TenantContext;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Each recruiter's sending identity on the agency's reply subdomain (IATS-273): the local part of
 * their From address, their display name, where the no-reply copy goes, and their time zone for the
 * daily queue. The copy address must be on the agency's own domain, so a copy of a submittal cannot
 * be sent to an outside address. Only the signed-in recruiter's own row is read or written.
 */
@Service
public class MailSenderService {

    static final Pattern LOCAL = Pattern.compile("^[a-z0-9][a-z0-9._-]{0,39}$");
    static final Set<String> RESERVED = Set.of(
            "decisions", "no-reply", "noreply", "postmaster", "abuse", "mailer-daemon", "bounce", "bounces", "admin",
            "hostmaster", "webmaster", "security", "root");
    static final int MAX_NAME = 120;

    private final NamedParameterJdbcTemplate jdbc;
    private final MailDomainService domains;

    public MailSenderService(NamedParameterJdbcTemplate jdbc, MailDomainService domains) {
        this.jdbc = jdbc;
        this.domains = domains;
    }

    public record Sender(String localPart, String displayName, String copyTo, String timeZone, String address) {}

    @Transactional(readOnly = true)
    public Optional<Sender> mine(UUID user) {
        UUID tenant = TenantContext.requireTenant();
        if (user == null) return Optional.empty();
        return find(tenant, user);
    }

    Optional<Sender> find(UUID tenant, UUID user) {
        String reply = domains.row(tenant).map(MailDomainService.Row::replyHost).orElse(null);
        return jdbc.query(
                "SELECT local_part, display_name, copy_to, time_zone FROM agency_mail_senders WHERE tenant_id = :t AND user_id = :u",
                new MapSqlParameterSource("t", tenant).addValue("u", user),
                (rs, n) -> new Sender(rs.getString("local_part"), rs.getString("display_name"), rs.getString("copy_to"),
                        rs.getString("time_zone"), reply == null ? null : rs.getString("local_part") + "@" + reply))
                .stream().findFirst();
    }

    @Transactional
    public Sender save(UUID user, String localPart, String displayName, String copyTo, String timeZone) {
        UUID tenant = TenantContext.requireTenant();
        if (user == null) throw MailErrors.invalid("A person must be signed in to set a sending address");
        MailDomainService.Row domain = domains.row(tenant).orElseThrow(() -> MailErrors.conflict(
                ApplicationErrorCodes.MAIL_DOMAIN_NOT_FOUND, "Your firm adds its sending domain first."));
        String local = localPart == null ? "" : localPart.strip().toLowerCase();
        if (!LOCAL.matcher(local).matches() || local.contains("..") || local.endsWith(".")) {
            throw MailErrors.invalid("Use letters, numbers, dots, dashes or underscores, such as sam or sam.lee");
        }
        if (RESERVED.contains(local) || local.startsWith("s-")) throw MailErrors.invalid("That address is kept for Insyght");
        String name = displayName == null ? "" : displayName.strip();
        if (name.isEmpty() || name.length() > MAX_NAME || name.chars().anyMatch(c -> c < ' ' || c == 0x7f)) {
            throw MailErrors.invalid("Enter the name clients see, up to " + MAX_NAME + " characters");
        }
        String copy = null;
        if (copyTo != null && !copyTo.isBlank()) {
            if (!"VERIFIED".equals(domain.status())) {
                throw MailErrors.invalid("Verify your sending domain before adding a copy address");
            }
            copy = DomainNames.address(copyTo);
            if (copy == null) throw MailErrors.invalid("The copy address is not an email address");
            if (!DomainNames.onDomain(copy, domain.domain()) || DomainNames.onDomain(copy, domain.replyHost())) {
                throw MailErrors.invalid("Copies go only to your own mailbox on " + domain.domain());
            }
        }
        String zone = timeZone == null || timeZone.isBlank() ? "UTC" : timeZone.strip();
        if (!"UTC".equals(zone) && !ShortlistService.isRegionZone(zone)) throw MailErrors.invalid("Choose a time zone such as Europe/London");
        try {
            jdbc.update(
                    """
                    INSERT INTO agency_mail_senders (tenant_id, user_id, local_part, display_name, copy_to, time_zone)
                    VALUES (:t, :u, :l, :n, :c, :z)
                    ON CONFLICT (tenant_id, user_id) DO UPDATE SET local_part = EXCLUDED.local_part,
                        display_name = EXCLUDED.display_name, copy_to = EXCLUDED.copy_to, time_zone = EXCLUDED.time_zone,
                        updated_at = now()
                    """,
                    new MapSqlParameterSource("t", tenant).addValue("u", user).addValue("l", local).addValue("n", name)
                            .addValue("c", copy).addValue("z", zone));
        } catch (DuplicateKeyException e) {
            throw MailErrors.conflict(ApplicationErrorCodes.MAIL_SENDER_TAKEN, "A colleague already uses that address");
        }
        return find(tenant, user).orElseThrow();
    }

    /** The recruiter whose From address has this local part, for replies sent to it. */
    Optional<UUID> userByLocalPart(UUID tenant, String local) {
        return jdbc.queryForList("SELECT user_id FROM agency_mail_senders WHERE tenant_id = :t AND local_part = :l",
                new MapSqlParameterSource("t", tenant).addValue("l", local), UUID.class).stream().findFirst();
    }

    String zoneOf(UUID tenant, UUID user) {
        if (user == null) return "UTC";
        return jdbc.queryForList("SELECT time_zone FROM agency_mail_senders WHERE tenant_id = :t AND user_id = :u",
                new MapSqlParameterSource("t", tenant).addValue("u", user), String.class).stream().findFirst().orElse("UTC");
    }
}
