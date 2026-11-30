package com.jobocate.platform.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

/** IATS-215: hosted services refuse dev identity headers and dev secrets. */
class HostedEnvironmentGuardTest {

    private static final String GOOD_SECRET = "a-real-secret-that-is-at-least-32-bytes-long";
    private static final String GOOD_TOKEN = "a-real-internal-token";

    @AfterEach
    void clear() {
        System.clearProperty(HostedEnvironmentGuard.PROPERTY);
    }

    private static final String ISSUER = "https://id.insyght.example/realms/insyght";

    private static JobocateSecurityProperties props(String secret, boolean devHeaders, String token) {
        return new JobocateSecurityProperties(secret, devHeaders, token, null, ISSUER);
    }

    @Test
    void localAndUnnamedEnvironmentsAllowDevSettings() {
        for (String env : new String[] {null, "local", "TEST", "ci"}) {
            assertThatCode(() -> HostedEnvironmentGuard.enforce(env, props(null, true, null)))
                    .as(String.valueOf(env))
                    .doesNotThrowAnyException();
        }
    }

    @Test
    void hostedEnvironmentWithRealSettingsStarts() {
        assertThatCode(() -> HostedEnvironmentGuard.enforce("staging", props(GOOD_SECRET, false, GOOD_TOKEN)))
                .doesNotThrowAnyException();
    }

    @Test
    void hostedEnvironmentRefusesDevHeaders() {
        assertThatThrownBy(() -> HostedEnvironmentGuard.enforce("prod", props(GOOD_SECRET, true, GOOD_TOKEN)))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("environment 'prod'")
                .hasMessageContaining("dev identity headers are enabled");
    }

    @Test
    void hostedEnvironmentRefusesDevOrShortSecretsWithoutPrintingThem() {
        // Blank secret and token fall back to the built-in dev values.
        assertThatThrownBy(() -> HostedEnvironmentGuard.enforce("pilot", props("", false, "")))
                .hasMessageContaining("JWT secret is the built-in dev value")
                .hasMessageContaining("internal service token is the built-in dev value")
                .hasMessageNotContaining(HostedEnvironmentGuard.DEV_JWT_SECRET)
                .hasMessageNotContaining(HostedEnvironmentGuard.DEV_INTERNAL_TOKEN);
        assertThatThrownBy(() -> HostedEnvironmentGuard.enforce("pilot", props("short-secret", false, GOOD_TOKEN)))
                .hasMessageContaining("shorter than 32 bytes")
                .hasMessageNotContaining("short-secret");
    }

    @Test
    void hostedEnvironmentNeedsAnHttpsSignInProvider() {
        assertThatThrownBy(() -> HostedEnvironmentGuard.enforce("prod",
                        new JobocateSecurityProperties(GOOD_SECRET, false, GOOD_TOKEN, null)))
                .hasMessageContaining("no sign-in provider is configured");
        assertThatThrownBy(() -> HostedEnvironmentGuard.enforce("prod",
                        new JobocateSecurityProperties(GOOD_SECRET, false, GOOD_TOKEN, null, "http://id.example/realms/x")))
                .hasMessageContaining("must use https");
    }

    @Test
    void systemPropertyNamesTheEnvironment() {
        System.setProperty(HostedEnvironmentGuard.PROPERTY, " staging ");
        assertThat(HostedEnvironmentGuard.currentEnvironment()).isEqualTo("staging");
        assertThat(HostedEnvironmentGuard.isLocal("staging")).isFalse();
        assertThat(HostedEnvironmentGuard.isLocal(null)).isTrue();
    }
}
