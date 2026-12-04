package com.jobocate.platform.security;

import static org.assertj.core.api.Assertions.assertThat;

import com.sun.net.httpserver.HttpServer;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Jwks;
import jakarta.servlet.http.HttpServletResponse;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.interfaces.RSAPublicKey;
import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.context.SecurityContextHolder;

/** IATS-219: Keycloak-style RS256 tokens, checked against the provider's JWKS. Generated keys only. */
class OidcTokenTest {

    private static final byte[] SECRET = "test-secret-must-be-32-bytes-or-more!".getBytes(StandardCharsets.UTF_8);

    private HttpServer server;
    private String issuer;
    private final AtomicReference<String> jwks = new AtomicReference<>();
    private final AtomicInteger fetches = new AtomicInteger();
    private KeyPair key;

    @BeforeEach
    void start() throws Exception {
        key = Jwts.SIG.RS256.keyPair().build();
        jwks.set(jwksFor(Map.of("k1", key)));
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/realms/insyght/protocol/openid-connect/certs", ex -> {
            fetches.incrementAndGet();
            byte[] body = jwks.get().getBytes(StandardCharsets.UTF_8);
            ex.sendResponseHeaders(200, body.length);
            ex.getResponseBody().write(body);
            ex.close();
        });
        server.start();
        issuer = "http://127.0.0.1:" + server.getAddress().getPort() + "/realms/insyght";
    }

    @AfterEach
    void stop() {
        server.stop(0);
        SecurityContextHolder.clearContext();
    }

    private static String jwksFor(Map<String, KeyPair> pairs) {
        StringBuilder sb = new StringBuilder("{\"keys\":[");
        boolean first = true;
        for (var e : pairs.entrySet()) {
            if (!first) sb.append(',');
            first = false;
            var jwk = Jwks.builder().key((RSAPublicKey) e.getValue().getPublic()).id(e.getKey()).build();
            sb.append(Jwks.UNSAFE_JSON(jwk));
        }
        return sb.append("]}").toString();
    }

    private String token(KeyPair signer, String kid, String iss, String tenant, Instant exp) {
        var b = Jwts.builder()
                .header().keyId(kid).and()
                .subject(UUID.randomUUID().toString())
                .issuer(iss)
                .issuedAt(Date.from(Instant.now()))
                .expiration(Date.from(exp))
                .claim("realm_access", Map.of("roles", List.of("RECRUITER", "offline_access")));
        if (tenant != null) b.claim("tenant_id", tenant);
        return b.signWith(signer.getPrivate()).compact();
    }

    private record Outcome(int status, JobocateAuthentication auth) {}

    private Outcome call(TenantIdentityFilter filter, String jwt) throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/v1/jobs");
        req.addHeader("Authorization", "Bearer " + jwt);
        MockHttpServletResponse res = new MockHttpServletResponse();
        AtomicReference<JobocateAuthentication> seen = new AtomicReference<>();
        filter.doFilter(req, res, (rq, rs) ->
                seen.set((JobocateAuthentication) SecurityContextHolder.getContext().getAuthentication()));
        return new Outcome(res.getStatus(), seen.get());
    }

    private TenantIdentityFilter filter() {
        return new TenantIdentityFilter(SECRET, false, issuer, new OidcKeyLocator(URI.create(issuer + "/protocol/openid-connect/certs")));
    }

    @Test
    void validProviderTokenResolvesFirmUserAndRealmRoles() throws Exception {
        UUID tenant = UUID.randomUUID();
        Outcome o = call(filter(), token(key, "k1", issuer, tenant.toString(), Instant.now().plusSeconds(60)));
        assertThat(o.status()).isEqualTo(HttpServletResponse.SC_OK);
        assertThat(o.auth().tenantId()).isEqualTo(tenant);
        assertThat(o.auth().userId()).isNotNull();
        assertThat(o.auth().roles()).containsExactly(Role.RECRUITER);
    }

    @Test
    void wrongIssuerExpiredOrNoFirmAreRefused() throws Exception {
        TenantIdentityFilter f = filter();
        String tenant = UUID.randomUUID().toString();
        assertThat(call(f, token(key, "k1", "https://evil.example/realms/insyght", tenant, Instant.now().plusSeconds(60))).status())
                .isEqualTo(HttpServletResponse.SC_UNAUTHORIZED);
        assertThat(call(f, token(key, "k1", issuer, tenant, Instant.now().minusSeconds(60))).status())
                .isEqualTo(HttpServletResponse.SC_UNAUTHORIZED);
        assertThat(call(f, token(key, "k1", issuer, null, Instant.now().plusSeconds(60))).status())
                .isEqualTo(HttpServletResponse.SC_UNAUTHORIZED);
    }

    @Test
    void aKeyThatIsNotTheProvidersIsRefused() throws Exception {
        KeyPair stranger = Jwts.SIG.RS256.keyPair().build();
        Outcome o = call(filter(), token(stranger, "k1", issuer, UUID.randomUUID().toString(), Instant.now().plusSeconds(60)));
        assertThat(o.status()).isEqualTo(HttpServletResponse.SC_UNAUTHORIZED);
    }

    @Test
    void rotatedKeyIsFetchedOnceAndUnknownKidsDoNotHammerTheProvider() throws Exception {
        TenantIdentityFilter f = filter();
        String tenant = UUID.randomUUID().toString();
        assertThat(call(f, token(key, "k1", issuer, tenant, Instant.now().plusSeconds(60))).status()).isEqualTo(200);
        assertThat(fetches.get()).isEqualTo(1);
        // Unknown kid within the refresh window: refused without another fetch.
        assertThat(call(f, token(key, "nope", issuer, tenant, Instant.now().plusSeconds(60))).status()).isEqualTo(401);
        assertThat(fetches.get()).isEqualTo(1);

        KeyPair rotated = Jwts.SIG.RS256.keyPair().build();
        jwks.set(jwksFor(Map.of("k1", key, "k2", rotated)));
        OidcKeyLocator fresh = new OidcKeyLocator(URI.create(issuer + "/protocol/openid-connect/certs"));
        TenantIdentityFilter f2 = new TenantIdentityFilter(SECRET, false, issuer, fresh);
        assertThat(call(f2, token(rotated, "k2", issuer, tenant, Instant.now().plusSeconds(60))).status()).isEqualTo(200);
    }

    @Test
    void devHmacTokensStillWorkAlongsideTheProvider() throws Exception {
        UUID tenant = UUID.randomUUID();
        String hs = Jwts.builder().subject(UUID.randomUUID().toString()).claim("tenant_id", tenant.toString())
                .claim("roles", List.of("TENANT_ADMIN")).expiration(Date.from(Instant.now().plusSeconds(60)))
                .signWith(io.jsonwebtoken.security.Keys.hmacShaKeyFor(SECRET)).compact();
        Outcome o = call(filter(), hs);
        assertThat(o.status()).isEqualTo(200);
        assertThat(o.auth().roles()).containsExactly(Role.TENANT_ADMIN);
    }
}
