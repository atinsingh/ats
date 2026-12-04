package com.jobocate.application.integration.m365;

import java.util.Base64;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Microsoft 365 app registration (IATS-249). Off unless {@code jobocate.m365.enabled} is true and
 * the Azure app's client id and secret, the redirect address and a 32-byte token key are set.
 * Secrets come from the secret store, never Git.
 */
@Component
public class M365Settings {

    /** Delegated scopes: read the signed-in user, send as them, read free/busy. */
    public static final String SCOPES = "offline_access User.Read Mail.Send Calendars.Read";

    private final boolean enabled;
    private final String directory;
    private final String clientId;
    private final String clientSecret;
    private final String redirectUri;
    private final String authorityUrl;
    private final String graphUrl;
    private final byte[] tokenKey;

    public M365Settings(
            @Value("${jobocate.m365.enabled:false}") boolean enabled,
            @Value("${jobocate.m365.directory:organizations}") String directory,
            @Value("${jobocate.m365.client-id:}") String clientId,
            @Value("${jobocate.m365.client-secret:}") String clientSecret,
            @Value("${jobocate.m365.redirect-uri:}") String redirectUri,
            @Value("${jobocate.m365.authority-url:https://login.microsoftonline.com}") String authorityUrl,
            @Value("${jobocate.m365.graph-url:https://graph.microsoft.com/v1.0}") String graphUrl,
            @Value("${jobocate.m365.token-key:}") String tokenKey) {
        this.directory = strip(directory).replaceAll("[^A-Za-z0-9.-]", "");
        this.clientId = strip(clientId);
        this.clientSecret = strip(clientSecret);
        this.redirectUri = strip(redirectUri);
        this.authorityUrl = trimSlash(authorityUrl);
        this.graphUrl = trimSlash(graphUrl);
        this.tokenKey = decodeKey(tokenKey);
        this.enabled = enabled
                && !this.directory.isEmpty()
                && !this.clientId.isEmpty()
                && !this.clientSecret.isEmpty()
                && !this.redirectUri.isEmpty()
                && this.tokenKey != null;
    }

    private static String strip(String s) {
        return s == null ? "" : s.strip();
    }

    private static String trimSlash(String s) {
        return strip(s).replaceAll("/+$", "");
    }

    private static byte[] decodeKey(String b64) {
        if (b64 == null || b64.isBlank()) return null;
        try {
            byte[] k = Base64.getDecoder().decode(b64.strip());
            return k.length == 32 ? k : null;
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    /** True only when switched on and fully configured. */
    public boolean enabled() { return enabled; }
    public String directory() { return directory; }
    public String clientId() { return clientId; }
    public String clientSecret() { return clientSecret; }
    public String redirectUri() { return redirectUri; }
    public String authorityUrl() { return authorityUrl; }
    public String graphUrl() { return graphUrl; }
    byte[] tokenKey() { return tokenKey == null ? null : tokenKey.clone(); }

    @Override
    public String toString() {
        // Never print credentials or the key.
        return "M365Settings[enabled=" + enabled + ", directory=" + directory + "]";
    }
}
