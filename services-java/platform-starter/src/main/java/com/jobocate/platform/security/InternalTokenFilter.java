package com.jobocate.platform.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.List;
import java.util.regex.Pattern;
import org.springframework.http.HttpHeaders;
import org.springframework.lang.NonNull;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Authenticates {@code /internal/v1/**} requests using a static bearer token
 * shared between the Java services and the python workers
 * ({@code jobocate.internal-token}). On success an {@link
 * JobocateAuthentication#internal()} principal is installed in the
 * {@link SecurityContextHolder}; on failure a 401 is returned.
 *
 * <p>Replaced by mTLS / SPIFFE in production. The static token is only ever
 * used between trusted in-cluster services.
 */
public class InternalTokenFilter extends OncePerRequestFilter {

    /** Environment variable holding the public job portal's own token (IATS-226). */
    public static final String PORTAL_TOKEN_ENV = "JOBOCATE_PORTAL_TOKEN";

    /**
     * The only internal routes the internet-facing job portal needs. Its token opens nothing else,
     * so a leak from the portal can't reach parsing results, AI results or notifications.
     */
    static final List<Pattern> PORTAL_ROUTES = List.of(
            Pattern.compile("POST /internal/v1/intake/resumes"),
            Pattern.compile("POST /internal/v1/applications"),
            Pattern.compile("GET /internal/v1/jobs/[^/]+/apply-target"),
            Pattern.compile("(GET|POST) /internal/v1/interview-bookings/(lookup|book|decline)"),
            Pattern.compile("(GET|POST) /internal/v1/interview-guests/(lookup|submit)"),
            // IATS-239: client shortlist links on the portal.
            Pattern.compile("POST /internal/v1/shortlists/(lookup|respond)"));

    /** Environment variable holding inbound-mail-service's own token (IATS-273). */
    public static final String INBOUND_TOKEN_ENV = "JOBOCATE_INBOUND_TOKEN";

    /**
     * The only internal routes the internet-facing inbound mail service needs. Its token opens nothing
     * else, so a leak from the SMTP edge cannot read artifacts, candidates or notifications.
     */
    static final List<Pattern> INBOUND_ROUTES = List.of(
            Pattern.compile("POST /internal/v1/inbound-mail"),
            Pattern.compile("POST /internal/v1/inbound-mail/recipients"));

    private final byte[] expectedToken;
    private final byte[] portalToken;
    private final byte[] inboundToken;

    public InternalTokenFilter(String expectedToken) {
        this(expectedToken, null);
    }

    public InternalTokenFilter(String expectedToken, String portalToken) {
        this(expectedToken, portalToken, null);
    }

    public InternalTokenFilter(String expectedToken, String portalToken, String inboundToken) {
        this.expectedToken = expectedToken.getBytes(StandardCharsets.UTF_8);
        this.portalToken = scoped(portalToken, expectedToken);
        this.inboundToken = scoped(inboundToken, expectedToken);
    }

    private static byte[] scoped(String token, String expected) {
        return token == null || token.isBlank() || token.equals(expected) ? null : token.getBytes(StandardCharsets.UTF_8);
    }

    static boolean inboundRoute(String method, String uri) {
        String line = method + " " + uri;
        return INBOUND_ROUTES.stream().anyMatch(p -> p.matcher(line).matches());
    }

    static boolean portalRoute(String method, String uri) {
        String line = method + " " + uri;
        return PORTAL_ROUTES.stream().anyMatch(p -> p.matcher(line).matches());
    }

    @Override
    protected boolean shouldNotFilter(@NonNull HttpServletRequest request) {
        return !request.getRequestURI().startsWith("/internal/");
    }

    @Override
    protected void doFilterInternal(
            @NonNull HttpServletRequest request,
            @NonNull HttpServletResponse response,
            @NonNull FilterChain filterChain)
            throws ServletException, IOException {
        String header = request.getHeader(HttpHeaders.AUTHORIZATION);
        byte[] given = header != null && header.regionMatches(true, 0, "Bearer ", 0, "Bearer ".length())
                ? header.substring("Bearer ".length()).trim().getBytes(StandardCharsets.UTF_8)
                : null;
        // Constant-time comparisons, so response timing doesn't leak the token.
        boolean service = given != null && MessageDigest.isEqual(given, expectedToken);
        boolean portal = given != null && portalToken != null && MessageDigest.isEqual(given, portalToken)
                && portalRoute(request.getMethod(), request.getRequestURI());
        boolean inbound = given != null && inboundToken != null && MessageDigest.isEqual(given, inboundToken)
                && inboundRoute(request.getMethod(), request.getRequestURI());
        if (!service && !portal && !inbound) {
            response.sendError(HttpServletResponse.SC_UNAUTHORIZED, "Invalid internal credentials");
            return;
        }
        try {
            SecurityContextHolder.getContext().setAuthentication(JobocateAuthentication.internal());
            filterChain.doFilter(request, response);
        } finally {
            SecurityContextHolder.clearContext();
        }
    }
}
