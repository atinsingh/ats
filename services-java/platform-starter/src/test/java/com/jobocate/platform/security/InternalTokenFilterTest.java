package com.jobocate.platform.security;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.servlet.FilterChain;
import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.context.SecurityContextHolder;

class InternalTokenFilterTest {

    @AfterEach
    void clear() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void grantsSuperAdminAuthorityWhenTokenMatches() throws Exception {
        InternalTokenFilter filter = new InternalTokenFilter("the-token");
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/internal/v1/notifications");
        req.addHeader("Authorization", "Bearer the-token");
        MockHttpServletResponse res = new MockHttpServletResponse();

        boolean[] downstream = new boolean[1];
        FilterChain chain =
                (rq, rs) -> {
                    downstream[0] = true;
                    JobocateAuthentication auth =
                            (JobocateAuthentication)
                                    SecurityContextHolder.getContext().getAuthentication();
                    assertThat(auth).isNotNull();
                    assertThat(auth.hasRole(Role.SUPER_ADMIN)).isTrue();
                    assertThat(auth.tenantId()).isNull();
                };
        filter.doFilter(req, res, chain);
        assertThat(downstream[0]).isTrue();
    }

    @Test
    void rejectsMissingHeader() throws Exception {
        InternalTokenFilter filter = new InternalTokenFilter("the-token");
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/internal/v1/notifications");
        MockHttpServletResponse res = new MockHttpServletResponse();
        filter.doFilter(req, res, (rq, rs) -> {});
        assertThat(res.getStatus()).isEqualTo(HttpServletResponse.SC_UNAUTHORIZED);
    }

    @Test
    void rejectsWrongToken() throws Exception {
        InternalTokenFilter filter = new InternalTokenFilter("the-token");
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/internal/v1/notifications");
        req.addHeader("Authorization", "Bearer not-the-token");
        MockHttpServletResponse res = new MockHttpServletResponse();
        filter.doFilter(req, res, (rq, rs) -> {});
        assertThat(res.getStatus()).isEqualTo(HttpServletResponse.SC_UNAUTHORIZED);
    }

    @Test
    void skipsNonInternalPaths() throws Exception {
        InternalTokenFilter filter = new InternalTokenFilter("the-token");
        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/v1/jobs");
        MockHttpServletResponse res = new MockHttpServletResponse();
        boolean[] downstream = new boolean[1];
        filter.doFilter(req, res, (rq, rs) -> downstream[0] = true);
        assertThat(downstream[0]).isTrue();
        assertThat(SecurityContextHolder.getContext().getAuthentication()).isNull();
    }

    // IATS-226: the public portal's token opens only the portal's routes.
    private int status(InternalTokenFilter f, String method, String uri, String token) throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest(method, uri);
        req.addHeader("Authorization", "Bearer " + token);
        MockHttpServletResponse res = new MockHttpServletResponse();
        f.doFilter(req, res, (rq, rs) -> {});
        return res.getStatus();
    }

    @Test
    void portalTokenOpensOnlyPortalRoutes() throws Exception {
        InternalTokenFilter f = new InternalTokenFilter("service-token", "portal-token");
        assertThat(status(f, "POST", "/internal/v1/intake/resumes", "portal-token")).isEqualTo(200);
        assertThat(status(f, "GET", "/internal/v1/jobs/abc/apply-target", "portal-token")).isEqualTo(200);
        assertThat(status(f, "POST", "/internal/v1/interview-guests/submit", "portal-token")).isEqualTo(200);
        assertThat(status(f, "POST", "/internal/v1/shortlists/lookup", "portal-token")).isEqualTo(200);
        assertThat(status(f, "POST", "/internal/v1/shortlists/respond", "portal-token")).isEqualTo(200);
        assertThat(status(f, "GET", "/internal/v1/shortlists", "portal-token")).isEqualTo(401);
        assertThat(status(f, "POST", "/internal/v1/resumes/abc/parsed", "portal-token")).isEqualTo(401);
        assertThat(status(f, "POST", "/internal/v1/ai-artifacts/abc/result", "portal-token")).isEqualTo(401);
        assertThat(status(f, "POST", "/internal/v1/notifications", "portal-token")).isEqualTo(401);
        // The service token still opens everything internal.
        assertThat(status(f, "POST", "/internal/v1/resumes/abc/parsed", "service-token")).isEqualTo(200);
    }

    @Test
    void portalTokenEqualToTheServiceTokenIsIgnored() throws Exception {
        InternalTokenFilter f = new InternalTokenFilter("same", "same");
        assertThat(status(f, "POST", "/internal/v1/notifications", "same")).isEqualTo(200);
        assertThat(status(f, "POST", "/internal/v1/notifications", "other")).isEqualTo(401);
    }

    @Test
    void theInboundTokenOpensOnlyTheInboundMailRoutes() throws Exception {
        InternalTokenFilter filter = new InternalTokenFilter("the-token", null, "inbound-token");
        for (String[] ok : new String[][] {{"POST", "/internal/v1/inbound-mail"}, {"POST", "/internal/v1/inbound-mail/recipients"}}) {
            MockHttpServletRequest req = new MockHttpServletRequest(ok[0], ok[1]);
            req.addHeader("Authorization", "Bearer inbound-token");
            boolean[] passed = new boolean[1];
            filter.doFilter(req, new MockHttpServletResponse(), (rq, rs) -> passed[0] = true);
            assertThat(passed[0]).as(ok[1]).isTrue();
        }
        for (String[] no : new String[][] {{"GET", "/internal/v1/inbound-mail/recipients"}, {"POST", "/internal/v1/inbound-mail/reseal"},
                {"GET", "/internal/v1/ai-artifacts/x/inputs"}, {"POST", "/internal/v1/notifications"}, {"POST", "/internal/v1/inbound-mail/"}}) {
            MockHttpServletRequest req = new MockHttpServletRequest(no[0], no[1]);
            req.addHeader("Authorization", "Bearer inbound-token");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, (rq, rs) -> {});
            assertThat(res.getStatus()).as(no[0] + " " + no[1]).isEqualTo(HttpServletResponse.SC_UNAUTHORIZED);
        }
    }
}
