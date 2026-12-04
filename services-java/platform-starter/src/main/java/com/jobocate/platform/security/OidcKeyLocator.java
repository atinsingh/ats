package com.jobocate.platform.security;

import io.jsonwebtoken.JwsHeader;
import io.jsonwebtoken.LocatorAdapter;
import io.jsonwebtoken.security.Jwk;
import io.jsonwebtoken.security.JwkSet;
import io.jsonwebtoken.security.Jwks;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.security.Key;
import java.security.PublicKey;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Finds the identity provider's public signing key for a token (IATS-219). Keys come from the
 * provider's JWKS endpoint and are cached by {@code kid}. A token with an unknown {@code kid}
 * triggers a refresh, at most once per {@link #MIN_REFRESH}, so key rotation works without letting
 * random kids hammer the provider. The first fetch is lazy, so a service starts even if the
 * provider is still booting.
 */
public class OidcKeyLocator extends LocatorAdapter<Key> {

    static final Duration MIN_REFRESH = Duration.ofSeconds(60);
    private static final Logger log = LoggerFactory.getLogger(OidcKeyLocator.class);

    private final URI jwksUri;
    private final HttpClient http;
    private final Clock clock;
    private final Map<String, PublicKey> keys = new ConcurrentHashMap<>();
    private volatile Instant lastFetch = Instant.EPOCH;

    public OidcKeyLocator(URI jwksUri) {
        this(jwksUri, HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build(), Clock.systemUTC());
    }

    OidcKeyLocator(URI jwksUri, HttpClient http, Clock clock) {
        this.jwksUri = jwksUri;
        this.http = http;
        this.clock = clock;
    }

    /** Keycloak's JWKS endpoint for an issuer such as {@code https://id.example/realms/insyght}. */
    /**
     * Where to fetch signing keys. Normally the issuer's own Keycloak certs URL. {@code override}
     * (JOBOCATE_OIDC_JWKS_URI) is for networks where the services reach Keycloak at a different
     * address than the browser does, such as Docker Compose (keycloak:8180 vs localhost:8180). The
     * token's issuer is still checked against the configured issuer.
     */
    public static URI jwksUri(String issuer, String override) {
        if (override != null && !override.isBlank()) return URI.create(override.trim());
        return keycloakJwks(issuer);
    }

    public static URI keycloakJwks(String issuer) {
        String base = issuer.endsWith("/") ? issuer.substring(0, issuer.length() - 1) : issuer;
        return URI.create(base + "/protocol/openid-connect/certs");
    }

    @Override
    protected Key locate(JwsHeader header) {
        String kid = header.getKeyId();
        if (kid == null || kid.isBlank()) {
            throw new io.jsonwebtoken.security.SecurityException("token has no key id");
        }
        PublicKey key = keys.get(kid);
        if (key == null && refreshAllowed()) {
            refresh();
            key = keys.get(kid);
        }
        if (key == null) {
            throw new io.jsonwebtoken.security.SecurityException("unknown signing key");
        }
        return key;
    }

    private synchronized boolean refreshAllowed() {
        Instant now = clock.instant();
        if (Duration.between(lastFetch, now).compareTo(MIN_REFRESH) < 0) return false;
        lastFetch = now;
        return true;
    }

    private void refresh() {
        try {
            HttpResponse<String> res = http.send(
                    HttpRequest.newBuilder(jwksUri).timeout(Duration.ofSeconds(5)).GET().build(),
                    HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() != 200) {
                log.warn("JWKS fetch from {} returned {}", jwksUri, res.statusCode());
                return;
            }
            JwkSet set = Jwks.setParser().ignoreUnsupported(true).build().parse(res.body());
            for (Jwk<?> jwk : set.getKeys()) {
                if (jwk.getId() != null && jwk.toKey() instanceof PublicKey pk) {
                    keys.put(jwk.getId(), pk);
                }
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (Exception e) {
            log.warn("JWKS fetch from {} failed: {}", jwksUri, e.getClass().getSimpleName());
        }
    }
}
