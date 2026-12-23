package com.jobocate.application.mail;

import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Settings for sending from agency subdomains and receiving replies (IATS-273). Without
 * {@code JOBOCATE_MAIL_KEY}, {@code JOBOCATE_MAIL_INBOUND_HOST} and {@code JOBOCATE_MAIL_SPF} no
 * domain can be registered and nothing is sent (fails closed).
 */
@Component
public class MailSettings {

    private static final Logger log = LoggerFactory.getLogger(MailSettings.class);

    private final byte[] key;
    private final byte[] previousKey;
    private final String inboundHost;
    private final String spfMechanism;
    private final List<String> platformDomains;
    private final String appUrl;
    private final String selectorPrefix;

    public MailSettings(
            @Value("${jobocate.mail.key:}") String key,
            @Value("${jobocate.mail.inbound-host:}") String inboundHost,
            @Value("${jobocate.mail.spf:}") String spfMechanism,
            @Value("${jobocate.mail.platform-domains:insyght.app,jobocate.com}") String platformDomains,
            @Value("${jobocate.mail.app-url:}") String appUrl,
            @Value("${jobocate.mail.dkim-selector-prefix:insyght}") String selectorPrefix,
            @Value("${jobocate.mail.key-previous:}") String previousKey) {
        byte[] k = null;
        if (key != null && !key.isBlank()) {
            try {
                k = Base64.getDecoder().decode(key.trim());
            } catch (IllegalArgumentException e) {
                k = null;
            }
            if (k == null || k.length < 32) {
                log.error("JOBOCATE_MAIL_KEY must be at least 32 random bytes, base64. Agency mail is off.");
                k = null;
            }
        }
        this.key = k;
        byte[] prev = null;
        if (previousKey != null && !previousKey.isBlank()) {
            try {
                prev = Base64.getDecoder().decode(previousKey.trim());
            } catch (IllegalArgumentException e) {
                prev = null;
            }
            if (prev == null || prev.length < 32) {
                log.error("JOBOCATE_MAIL_KEY_PREVIOUS is not 32+ bytes of base64; values sealed with it cannot be opened.");
                prev = null;
            }
        }
        this.previousKey = prev;
        this.inboundHost = inboundHost == null ? "" : inboundHost.trim().toLowerCase();
        this.spfMechanism = spfMechanism == null ? "" : spfMechanism.trim();
        this.platformDomains = Arrays.stream(platformDomains.split(",")).map(String::trim).filter(s -> !s.isEmpty()).toList();
        this.appUrl = appUrl == null ? "" : appUrl.replaceAll("/+$", "");
        this.selectorPrefix = selectorPrefix;
        if (!enabled()) {
            log.warn("Agency mail is off until JOBOCATE_MAIL_KEY, JOBOCATE_MAIL_INBOUND_HOST and JOBOCATE_MAIL_SPF are set.");
        }
    }

    public boolean enabled() {
        return key != null && !inboundHost.isBlank() && !spfMechanism.isBlank();
    }

    byte[] key() {
        return key.clone();
    }

    /** The previous key during a rotation, or null. */
    byte[] previousKey() {
        return previousKey == null ? null : previousKey.clone();
    }

    /** The envelope for one purpose: seals with the current key, opens with the current or previous one. */
    SecretBox box(String purpose) {
        return new SecretBox(key, previousKey, purpose);
    }

    public String inboundHost() {
        return inboundHost;
    }

    public String spfMechanism() {
        return spfMechanism;
    }

    public List<String> platformDomains() {
        return platformDomains;
    }

    /** The recruiter app's address, for the "reply in Insyght" link. Blank leaves the link out. */
    public String appUrl() {
        return appUrl;
    }

    public String selectorPrefix() {
        return selectorPrefix;
    }
}
