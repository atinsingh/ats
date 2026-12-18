package com.jobocate.application.integration.bullhorn;

import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Bullhorn connection for the pilot firm (IATS-244). Off unless {@code jobocate.bullhorn.enabled}
 * is true and every credential is set. One firm per deployment for the pilot: the firm's tenant id
 * is configured, never taken from a request. Secrets come from the secret store, never Git.
 */
@Component
public class BullhornSettings {

    private final boolean enabled;
    private final UUID tenantId;
    private final String loginInfoUrl;
    private final String clientId;
    private final String clientSecret;
    private final String username;
    private final String password;
    private final String subscriptionId;

    public BullhornSettings(
            @Value("${jobocate.bullhorn.enabled:false}") boolean enabled,
            @Value("${jobocate.bullhorn.tenant-id:}") String tenantId,
            @Value("${jobocate.bullhorn.login-info-url:https://rest.bullhornstaffing.com/rest-services/loginInfo}")
                    String loginInfoUrl,
            @Value("${jobocate.bullhorn.client-id:}") String clientId,
            @Value("${jobocate.bullhorn.client-secret:}") String clientSecret,
            @Value("${jobocate.bullhorn.username:}") String username,
            @Value("${jobocate.bullhorn.password:}") String password,
            @Value("${jobocate.bullhorn.subscription-id:insyght}") String subscriptionId) {
        this.tenantId = tenantId == null || tenantId.isBlank() ? null : UUID.fromString(tenantId.strip());
        this.loginInfoUrl = loginInfoUrl.strip();
        this.clientId = strip(clientId);
        this.clientSecret = strip(clientSecret);
        this.username = strip(username);
        this.password = strip(password);
        this.subscriptionId = strip(subscriptionId).replaceAll("[^A-Za-z0-9_-]", "");
        this.enabled = enabled
                && this.tenantId != null
                && !this.clientId.isEmpty()
                && !this.clientSecret.isEmpty()
                && !this.username.isEmpty()
                && !this.password.isEmpty()
                && !this.subscriptionId.isEmpty();
    }

    private static String strip(String s) {
        return s == null ? "" : s.strip();
    }

    /** True only when switched on and fully configured. */
    public boolean enabled() { return enabled; }
    public UUID tenantId() { return tenantId; }
    public String loginInfoUrl() { return loginInfoUrl; }
    public String clientId() { return clientId; }
    public String clientSecret() { return clientSecret; }
    public String username() { return username; }
    public String password() { return password; }
    public String subscriptionId() { return subscriptionId; }

    @Override
    public String toString() {
        // Never print credentials.
        return "BullhornSettings[enabled=" + enabled + ", tenantId=" + tenantId + "]";
    }
}
