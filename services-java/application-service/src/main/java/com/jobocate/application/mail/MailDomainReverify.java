package com.jobocate.application.mail;

import com.jobocate.platform.tenant.TenantContext;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * IATS-273: checks every VERIFIED domain's DNS again each day. A domain whose records no longer check
 * out becomes FAILED, which stops sending from it until the agency fixes its DNS and verifies again.
 * Each domain is checked under its own tenant.
 */
@Component
public class MailDomainReverify {

    private static final Logger log = LoggerFactory.getLogger(MailDomainReverify.class);

    private final NamedParameterJdbcTemplate jdbc;
    private final MailDomainService domains;
    private final MailSettings settings;

    public MailDomainReverify(NamedParameterJdbcTemplate jdbc, MailDomainService domains, MailSettings settings) {
        this.jdbc = jdbc;
        this.domains = domains;
        this.settings = settings;
    }

    @Scheduled(cron = "${jobocate.mail.reverify-cron:0 15 4 * * *}")
    public void nightly() {
        if (settings.enabled()) reverifyAll();
    }

    /** Returns how many domains were demoted. */
    public int reverifyAll() {
        int demoted = 0;
        for (UUID tenant : jdbc.queryForList(
                "SELECT tenant_id FROM agency_mail_domains WHERE status = 'VERIFIED'", Map.of(), UUID.class)) {
            UUID previous = TenantContext.currentTenantOrNull();
            try {
                TenantContext.setCurrentTenant(tenant);
                if (!"VERIFIED".equals(domains.verify(null).status())) demoted++;
            } catch (RuntimeException e) {
                log.warn("re-verifying the mail domain of tenant {} failed: {}", tenant, e.getClass().getSimpleName());
            } finally {
                if (previous == null) TenantContext.clear();
                else TenantContext.setCurrentTenant(previous);
            }
        }
        if (demoted > 0) log.warn("{} agency mail domains failed their daily DNS check and can no longer send", demoted);
        return demoted;
    }
}
