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

    private final byte[] expectedToken;
    private final byte[] portalToken;

    public InternalTokenFilter(String expectedToken) {
        this(expectedToken, null);
    }

    public InternalTokenFilter(String expectedToken, String portalToken) {
        this.expectedToken = expectedToken.getBytes(StandardCharsets.UTF_8);
        this.portalToken = portalToken == null || portalToken.isBlank() || portalToken.equals(expectedToken)
                ? null
                : portalToken.getBytes(StandardCharsets.UTF_8);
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
        if (!service && !portal) {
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
