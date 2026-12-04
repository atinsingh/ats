package com.jobocate.platform.security;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import org.junit.jupiter.api.Test;

/** Keys come from the issuer's certs URL unless JOBOCATE_OIDC_JWKS_URI points elsewhere. */
class OidcJwksUriTest {

    private static final String ISSUER = "http://localhost:8180/realms/insyght";

    @Test
    void defaultsToTheIssuersCertsUrl() {
        assertThat(OidcKeyLocator.jwksUri(ISSUER, null))
                .isEqualTo(URI.create(ISSUER + "/protocol/openid-connect/certs"));
        assertThat(OidcKeyLocator.jwksUri(ISSUER + "/", "  "))
                .isEqualTo(URI.create(ISSUER + "/protocol/openid-connect/certs"));
    }

    @Test
    void overrideWinsForComposeNetworks() {
        assertThat(OidcKeyLocator.jwksUri(ISSUER, " http://keycloak:8180/realms/insyght/protocol/openid-connect/certs "))
                .isEqualTo(URI.create("http://keycloak:8180/realms/insyght/protocol/openid-connect/certs"));
    }
}
