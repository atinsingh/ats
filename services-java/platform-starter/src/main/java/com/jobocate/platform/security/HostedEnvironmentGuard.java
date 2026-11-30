package com.jobocate.platform.security;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Sign-in hardening (IATS-215). Outside a local machine, a service must not trust the
 * development identity headers or run on the built-in dev secrets, because either one lets
 * anyone pick a tenant. {@code JOBOCATE_ENVIRONMENT} (or {@code -Djobocate.environment}) names
 * where the service runs; anything other than local, test or ci is hosted, and a hosted
 * service with an unsafe setting refuses to start. The error names the settings, never a value.
 */
public final class HostedEnvironmentGuard {

    public static final String ENV_VAR = "JOBOCATE_ENVIRONMENT";
    public static final String PROPERTY = "jobocate.environment";
    static final Set<String> LOCAL = Set.of("local", "test", "ci");
    static final String DEV_JWT_SECRET = "jobocate-local-jwt-secret-change-me!!!";
    static final String DEV_INTERNAL_TOKEN = "jobocate-internal-dev-token";

    private static final Logger log = LoggerFactory.getLogger(HostedEnvironmentGuard.class);

    private HostedEnvironmentGuard() {}

    /** The environment name from the system property, else the environment variable; null if neither. */
    public static String currentEnvironment() {
        String p = System.getProperty(PROPERTY);
        if (p != null && !p.isBlank()) return p.trim();
        String e = System.getenv(ENV_VAR);
        return e == null || e.isBlank() ? null : e.trim();
    }

    public static boolean isLocal(String environment) {
        return environment == null || LOCAL.contains(environment.toLowerCase(Locale.ROOT));
    }

    /** Everything unsafe about these settings for a hosted environment. Empty when safe. */
    static List<String> problems(JobocateSecurityProperties props) {
        List<String> out = new ArrayList<>();
        if (props.allowDevTenantHeader()) {
            out.add("dev identity headers are enabled; set jobocate.security.allow-dev-tenant-header=false"
                    + " (JOBOCATE_ALLOW_HEADER_TENANT=false)");
        }
        if (DEV_JWT_SECRET.equals(props.jwtSecret())) {
            out.add("the JWT secret is the built-in dev value; set JOBOCATE_JWT_SECRET");
        } else if (props.jwtSecret().getBytes(StandardCharsets.UTF_8).length < 32) {
            out.add("the JWT secret is shorter than 32 bytes; set a longer JOBOCATE_JWT_SECRET");
        }
        if (props.oidcIssuer() == null) {
            out.add("no sign-in provider is configured; set JOBOCATE_OIDC_ISSUER to the Keycloak realm URL");
        } else if (!props.oidcIssuer().startsWith("https://")) {
            out.add("the sign-in provider URL must use https; fix JOBOCATE_OIDC_ISSUER");
        }
        if (DEV_INTERNAL_TOKEN.equals(props.internalToken())) {
            out.add("the internal service token is the built-in dev value; set the service's internal token");
        }
        return out;
    }

    /** Throws when a hosted environment runs with unsafe settings; warns when the environment is unnamed. */
    public static void enforce(String environment, JobocateSecurityProperties props) {
        if (isLocal(environment)) {
            if (environment == null && props.allowDevTenantHeader()) {
                log.warn("{} is not set and dev identity headers are enabled. Fine on a laptop;"
                        + " every hosted environment must set {}.", ENV_VAR, ENV_VAR);
            }
            return;
        }
        List<String> problems = problems(props);
        if (!problems.isEmpty()) {
            throw new IllegalStateException("Refusing to start in environment '" + environment + "': "
                    + String.join("; ", problems));
        }
    }
}
