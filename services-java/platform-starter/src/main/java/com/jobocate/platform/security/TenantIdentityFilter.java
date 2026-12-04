package com.jobocate.platform.security;

import com.jobocate.platform.tenant.MissingTenantException;
import com.jobocate.platform.tenant.TenantContext;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jws;
import io.jsonwebtoken.JwsHeader;
import io.jsonwebtoken.JwtParser;
import io.jsonwebtoken.Locator;
import io.jsonwebtoken.LocatorAdapter;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.Key;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import javax.crypto.SecretKey;
import org.springframework.http.HttpHeaders;
import org.springframework.lang.NonNull;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Resolves {@link TenantContext}, {@link UserContext}, and a Spring Security
 * {@link JobocateAuthentication} from a verified JWT or, when explicitly
 * enabled, the development-only headers ({@code X-Jobocate-Tenant-Id},
 * {@code X-Jobocate-User-Id}, {@code X-Jobocate-Roles}).
 *
 * <p>Header-based identity must never be enabled in production
 * ({@code jobocate.security.allow-dev-tenant-header=false}).
 */
public class TenantIdentityFilter extends OncePerRequestFilter {

    public static final String DEV_TENANT_HEADER = "X-Jobocate-Tenant-Id";
    public static final String DEV_USER_HEADER = "X-Jobocate-User-Id";
    public static final String DEV_ROLES_HEADER = "X-Jobocate-Roles";

    private final SecretKey jwtSecret;
    private final boolean allowDevTenantHeader;
    private final String oidcIssuer;
    private final JwtParser parser;

    public TenantIdentityFilter(byte[] jwtSecret, boolean allowDevTenantHeader) {
        this(jwtSecret, allowDevTenantHeader, null, null);
    }

    /**
     * With an identity provider (IATS-219): RS/ES/PS-signed tokens are checked against the provider's
     * keys and must carry its issuer; HS256 tokens are checked against the shared secret as before.
     */
    public TenantIdentityFilter(
            byte[] jwtSecret, boolean allowDevTenantHeader, String oidcIssuer, Locator<Key> oidcKeys) {
        this(jwtSecret, allowDevTenantHeader, oidcIssuer, oidcKeys, true);
    }

    /**
     * {@code acceptHmacTokens=false} (hosted services with an identity provider): shared-secret
     * HS256 tokens are refused, so a leaked or guessed secret cannot mint a sign-in (IATS-231).
     */
    public TenantIdentityFilter(
            byte[] jwtSecret, boolean allowDevTenantHeader, String oidcIssuer, Locator<Key> oidcKeys,
            boolean acceptHmacTokens) {
        this.jwtSecret = Keys.hmacShaKeyFor(padHmacSecret(jwtSecret));
        this.allowDevTenantHeader = allowDevTenantHeader;
        this.oidcIssuer = oidcIssuer;
        SecretKey hmac = this.jwtSecret;
        Locator<Key> locator = new LocatorAdapter<>() {
            @Override
            protected Key locate(JwsHeader header) {
                String alg = header.getAlgorithm();
                if (alg != null && alg.startsWith("HS")) {
                    if (!acceptHmacTokens) {
                        throw new io.jsonwebtoken.security.SecurityException("shared-secret tokens are not accepted here");
                    }
                    return hmac;
                }
                if (oidcKeys == null) throw new io.jsonwebtoken.security.SecurityException("no identity provider");
                return oidcKeys.locate(header);
            }
        };
        this.parser = Jwts.parser().keyLocator(locator).build();
    }

    @Override
    protected boolean shouldNotFilter(@NonNull HttpServletRequest request) {
        String path = request.getRequestURI();
        // Actuator, internal, (auth-issuing) public auth routes and partner webhooks bypass tenant
        // resolution. Webhooks carry no user or tenant; each controller verifies the partner's
        // signature itself (IATS-231).
        return path.startsWith("/actuator")
                || path.startsWith("/internal/")
                || path.startsWith("/api/auth/")
                || path.startsWith("/webhooks/");
    }

    @Override
    protected void doFilterInternal(
            @NonNull HttpServletRequest request,
            @NonNull HttpServletResponse response,
            @NonNull FilterChain filterChain)
            throws ServletException, IOException {
        try {
            ResolvedIdentity id = resolve(request);
            TenantContext.setCurrentTenant(id.tenantId());
            UserContext.setCurrentUser(id.userId());
            SecurityContextHolder.getContext()
                    .setAuthentication(
                            new JobocateAuthentication(id.userId(), id.tenantId(), id.roles()));
            // Controllers read the acting person from X-Jobocate-User-Id. Pin it to the resolved
            // identity so a signed-in caller can neither omit it nor name someone else.
            filterChain.doFilter(new ActingUserRequest(request, id.userId()), response);
        } catch (MissingTenantException ex) {
            response.sendError(HttpServletResponse.SC_UNAUTHORIZED, ex.getMessage());
        } catch (JwtException | IllegalArgumentException ex) {
            response.sendError(HttpServletResponse.SC_UNAUTHORIZED, "Invalid tenant credentials");
        } finally {
            TenantContext.clear();
            UserContext.clear();
            SecurityContextHolder.clearContext();
        }
    }

    private ResolvedIdentity resolve(HttpServletRequest request) {
        String auth = request.getHeader(HttpHeaders.AUTHORIZATION);
        if (auth != null && auth.regionMatches(true, 0, "Bearer ", 0, "Bearer ".length())) {
            String token = auth.substring("Bearer ".length()).trim();
            Jws<Claims> jws = parser.parseSignedClaims(token);
            Claims claims = jws.getPayload();
            // A token that never expires is a permanent key; refuse it (IATS-231).
            if (claims.getExpiration() == null) {
                throw new JwtException("token has no expiry");
            }
            String alg = jws.getHeader().getAlgorithm();
            if (alg == null || !alg.startsWith("HS")) {
                // A provider token must come from our provider, not merely be signed by a known key.
                if (oidcIssuer == null || !oidcIssuer.equals(claims.getIssuer())) {
                    throw new JwtException("wrong issuer");
                }
            }
            String tenant = claims.get("tenant_id", String.class);
            if (tenant == null || tenant.isBlank()) {
                throw new MissingTenantException("Token has no tenant");
            }
            UUID tenantId = UUID.fromString(tenant.trim());
            UUID userId = parseUuid(claims.getSubject());
            EnumSet<Role> roles = EnumSet.noneOf(Role.class);
            roles.addAll(parseRoles(claims.get("roles")));
            // Keycloak puts realm roles under realm_access.roles.
            if (claims.get("realm_access") instanceof java.util.Map<?, ?> realm) {
                roles.addAll(parseRoles(realm.get("roles")));
            }
            return new ResolvedIdentity(tenantId, userId, roles);
        }
        if (allowDevTenantHeader) {
            String header = request.getHeader(DEV_TENANT_HEADER);
            if (header != null && !header.isBlank()) {
                UUID tenantId = UUID.fromString(header.trim());
                UUID userId = parseUuid(request.getHeader(DEV_USER_HEADER));
                String rolesHeader = request.getHeader(DEV_ROLES_HEADER);
                // Dev convenience: when the operator hasn't pinned a role set we
                // grant every role so curl/test flows don't have to know which
                // role each route needs. Production has dev mode off entirely.
                Set<Role> roles =
                        (rolesHeader == null || rolesHeader.isBlank())
                                ? EnumSet.allOf(Role.class)
                                : parseRolesHeader(rolesHeader);
                return new ResolvedIdentity(tenantId, userId, roles);
            }
        }
        throw new MissingTenantException("Missing bearer token");
    }

    private static UUID parseUuid(String s) {
        if (s == null || s.isBlank()) return null;
        try {
            return UUID.fromString(s.trim());
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    @SuppressWarnings("unchecked")
    private static Set<Role> parseRoles(Object rolesClaim) {
        if (rolesClaim == null) return Set.of();
        if (rolesClaim instanceof List<?> list) {
            EnumSet<Role> out = EnumSet.noneOf(Role.class);
            for (Object o : list) {
                Role r = roleOrNull(String.valueOf(o));
                if (r != null) out.add(r);
            }
            return out;
        }
        if (rolesClaim instanceof String s) {
            return parseRolesHeader(s);
        }
        return Set.of();
    }

    private static Set<Role> parseRolesHeader(String header) {
        if (header == null || header.isBlank()) return Set.of();
        EnumSet<Role> out = EnumSet.noneOf(Role.class);
        for (String chunk : header.split(",")) {
            Role r = roleOrNull(chunk.trim());
            if (r != null) out.add(r);
        }
        return out;
    }

    private static Role roleOrNull(String s) {
        if (s == null || s.isBlank()) return null;
        try {
            return Role.valueOf(s.trim().toUpperCase());
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    /**
     * HS256 requires a key of sufficient length; pad short dev secrets deterministically for local DX.
     */
    private static byte[] padHmacSecret(byte[] secret) {
        if (secret.length >= 32) {
            return secret;
        }
        byte[] padded = new byte[32];
        System.arraycopy(secret, 0, padded, 0, Math.min(secret.length, 32));
        for (int i = secret.length; i < 32; i++) {
            padded[i] = (byte) i;
        }
        return padded;
    }

    public static byte[] devSecret() {
        return "jobocate-local-jwt-secret-change-me!!!".getBytes(StandardCharsets.UTF_8);
    }

    /** Replaces any client-sent X-Jobocate-User-Id with the resolved user (or removes it). */
    static final class ActingUserRequest extends jakarta.servlet.http.HttpServletRequestWrapper {
        private final String userId;

        ActingUserRequest(HttpServletRequest request, UUID userId) {
            super(request);
            this.userId = userId == null ? null : userId.toString();
        }

        private static boolean isUserHeader(String name) {
            return DEV_USER_HEADER.equalsIgnoreCase(name);
        }

        @Override
        public String getHeader(String name) {
            return isUserHeader(name) ? userId : super.getHeader(name);
        }

        @Override
        public java.util.Enumeration<String> getHeaders(String name) {
            if (!isUserHeader(name)) return super.getHeaders(name);
            return java.util.Collections.enumeration(userId == null ? List.of() : List.of(userId));
        }

        @Override
        public java.util.Enumeration<String> getHeaderNames() {
            List<String> names = new java.util.ArrayList<>();
            for (var e = super.getHeaderNames(); e.hasMoreElements(); ) {
                String n = e.nextElement();
                if (!isUserHeader(n)) names.add(n);
            }
            if (userId != null) names.add(DEV_USER_HEADER);
            return java.util.Collections.enumeration(names);
        }
    }

    private record ResolvedIdentity(UUID tenantId, UUID userId, Set<Role> roles) {}
}
