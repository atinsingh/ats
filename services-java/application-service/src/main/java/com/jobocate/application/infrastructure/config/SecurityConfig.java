package com.jobocate.application.infrastructure.config;

import com.jobocate.platform.security.JobocateSecurityProperties;
import com.jobocate.platform.security.JobocateSecuritySupport;
import com.jobocate.platform.security.Role;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.web.SecurityFilterChain;

@Configuration
@EnableWebSecurity
@EnableMethodSecurity
public class SecurityConfig {

    @Bean
    SecurityFilterChain securityFilterChain(
            HttpSecurity http,
            @Value("${jobocate.security.jwt-secret}") String jwtSecret,
            @Value("${jobocate.security.allow-dev-tenant-header:false}") boolean allowDevHeader,
            @Value("${jobocate.internal-token:jobocate-internal-dev-token}") String internalToken,
            @Value("${jobocate.security.oidc-issuer:}") String oidcIssuer)
            throws Exception {
        JobocateSecurityProperties props =
                new JobocateSecurityProperties(jwtSecret, allowDevHeader, internalToken, null, oidcIssuer);
        JobocateSecuritySupport.applyDefaults(http, props);
        http.authorizeHttpRequests(
                reg ->
                        reg.requestMatchers("/actuator/**", "/error")
                                .permitAll()
                                // IATS-231: partner webhooks prove themselves with a signature, checked in the controller.
                                .requestMatchers("/webhooks/background-checks/**")
                                .permitAll()
                                .requestMatchers("/internal/**")
                                .hasRole(Role.SUPER_ADMIN.name())
                                .requestMatchers("/api/v1/jobs/*/applications")
                                .hasAnyRole(
                                        Role.RECRUITER.name(),
                                        Role.HIRING_MANAGER.name(),
                                        Role.TENANT_ADMIN.name(),
                                        Role.SUPER_ADMIN.name())
                                .requestMatchers("/api/v1/reports/**", "/api/v1/activity")
                                .hasAnyRole(
                                        Role.RECRUITER.name(),
                                        Role.HIRING_MANAGER.name(),
                                        Role.TENANT_ADMIN.name(),
                                        Role.SUPER_ADMIN.name())
                                // IATS-230: background checks. Settings are the firm's admins only.
                                .requestMatchers(HttpMethod.PUT, "/api/v1/background-checks/settings")
                                .hasAnyRole(
                                        Role.TENANT_ADMIN.name(),
                                        Role.COMPLIANCE_ADMIN.name(),
                                        Role.SUPER_ADMIN.name())
                                .requestMatchers("/api/v1/background-checks", "/api/v1/background-checks/**")
                                .hasAnyRole(
                                        Role.RECRUITER.name(),
                                        Role.TENANT_ADMIN.name(),
                                        Role.COMPLIANCE_ADMIN.name(),
                                        Role.SUPER_ADMIN.name())
                                .requestMatchers("/api/v1/placements", "/api/v1/placements/**")
                                .hasAnyRole(
                                        Role.RECRUITER.name(),
                                        Role.HIRING_MANAGER.name(),
                                        Role.TENANT_ADMIN.name(),
                                        Role.SUPER_ADMIN.name())
                                // IATS-249: each recruiter's own Microsoft 365 mailbox and calendar.
                                .requestMatchers("/api/v1/m365", "/api/v1/m365/**")
                                .hasAnyRole(
                                        Role.RECRUITER.name(),
                                        Role.TENANT_ADMIN.name(),
                                        Role.SUPER_ADMIN.name())
                                .requestMatchers("/api/v1/next-steps", "/api/v1/next-steps/**")
                                .hasAnyRole(
                                        Role.RECRUITER.name(),
                                        Role.TENANT_ADMIN.name(),
                                        Role.SUPER_ADMIN.name())
                                .requestMatchers("/api/v1/vms-orders", "/api/v1/vms-orders/**")
                                .hasAnyRole(
                                        Role.RECRUITER.name(),
                                        Role.TENANT_ADMIN.name(),
                                        Role.SUPER_ADMIN.name())
                                // IATS-273: the firm's sending domain is the admins' to change; recruiters read it.
                                .requestMatchers(HttpMethod.POST, "/api/v1/mail/domain", "/api/v1/mail/domain/verify")
                                .hasAnyRole(Role.TENANT_ADMIN.name(), Role.SUPER_ADMIN.name())
                                .requestMatchers(HttpMethod.DELETE, "/api/v1/mail/domain")
                                .hasAnyRole(Role.TENANT_ADMIN.name(), Role.SUPER_ADMIN.name())
                                // IATS-273: the erasure review queue is the firm's admins' to work through.
                                .requestMatchers("/api/v1/mail/erasure-review", "/api/v1/mail/erasure-review/**")
                                .hasAnyRole(Role.TENANT_ADMIN.name(), Role.SUPER_ADMIN.name())
                                .requestMatchers("/api/v1/mail", "/api/v1/mail/**")
                                .hasAnyRole(
                                        Role.RECRUITER.name(),
                                        Role.TENANT_ADMIN.name(),
                                        Role.SUPER_ADMIN.name())
                                // IATS-271: how quickly a client answers its shortlist links.
                                .requestMatchers(HttpMethod.GET, "/api/v1/clients/*/responsiveness")
                                .hasAnyRole(
                                        Role.RECRUITER.name(),
                                        Role.HIRING_MANAGER.name(),
                                        Role.TENANT_ADMIN.name(),
                                        Role.SUPER_ADMIN.name())
                                // IATS-273: sending mail and recording decisions are the firm's recruiters' work,
                                // the same roles as /api/v1/mail/**; hiring managers keep read-only submittals.
                                .requestMatchers("/api/v1/submittals/*/mail/**", "/api/v1/submittals/*/decisions",
                                        "/api/v1/submittals/*/calls")
                                .hasAnyRole(
                                        Role.RECRUITER.name(),
                                        Role.TENANT_ADMIN.name(),
                                        Role.SUPER_ADMIN.name())
                                // Hiring managers read submittals; changing one (approve, client update, pass
                                // reason, withdraw, shortlist links) is the firm's recruiters' work.
                                .requestMatchers(HttpMethod.GET, "/api/v1/submittals", "/api/v1/submittals/**")
                                .hasAnyRole(
                                        Role.RECRUITER.name(),
                                        Role.HIRING_MANAGER.name(),
                                        Role.TENANT_ADMIN.name(),
                                        Role.SUPER_ADMIN.name())
                                .requestMatchers("/api/v1/submittals", "/api/v1/submittals/**")
                                .hasAnyRole(
                                        Role.RECRUITER.name(),
                                        Role.TENANT_ADMIN.name(),
                                        Role.SUPER_ADMIN.name())
                                .requestMatchers(
                                        "/api/v1/interviews",
                                        "/api/v1/interviews/**",
                                        "/api/v1/interview-kits",
                                        "/api/v1/interview-kits/**",
                                        "/api/v1/interview-bookings",
                                        "/api/v1/interview-bookings/**")
                                .hasAnyRole(
                                        Role.RECRUITER.name(),
                                        Role.HIRING_MANAGER.name(),
                                        Role.TENANT_ADMIN.name(),
                                        Role.SUPER_ADMIN.name())
                                // IATS-224/246: candidates apply through the apply link (intake),
                                // where the server works out who they are. This route takes the
                                // profile from the body, so it is recruiter work only.
                                .requestMatchers(HttpMethod.POST, "/api/v1/applications")
                                .hasAnyRole(
                                        Role.RECRUITER.name(),
                                        Role.TENANT_ADMIN.name(),
                                        Role.SUPER_ADMIN.name())
                                // IATS-257: moving a stage and recording requirement decisions is the
                                // firm's recruiters' call; hiring managers read and add notes only.
                                .requestMatchers(HttpMethod.POST, "/api/v1/applications/*/status")
                                .hasAnyRole(
                                        Role.RECRUITER.name(),
                                        Role.TENANT_ADMIN.name(),
                                        Role.SUPER_ADMIN.name())
                                .requestMatchers(HttpMethod.PUT, "/api/v1/applications/*/requirement-checks/*")
                                .hasAnyRole(
                                        Role.RECRUITER.name(),
                                        Role.TENANT_ADMIN.name(),
                                        Role.SUPER_ADMIN.name())
                                .requestMatchers("/api/v1/applications", "/api/v1/applications/**")
                                .hasAnyRole(
                                        Role.RECRUITER.name(),
                                        Role.HIRING_MANAGER.name(),
                                        Role.TENANT_ADMIN.name(),
                                        Role.SUPER_ADMIN.name())
                                .requestMatchers("/api/v1/ai-artifacts/review-queue")
                                .hasAnyRole(
                                        Role.RECRUITER.name(),
                                        Role.HIRING_MANAGER.name(),
                                        Role.TENANT_ADMIN.name(),
                                        Role.SUPER_ADMIN.name())
                                .requestMatchers("/api/v1/ai-artifacts", "/api/v1/ai-artifacts/**")
                                .hasAnyRole(
                                        Role.RECRUITER.name(),
                                        Role.HIRING_MANAGER.name(),
                                        Role.TENANT_ADMIN.name(),
                                        Role.SUPER_ADMIN.name())
                                // IATS-244: Bullhorn sync settings and links are the firm's admins only.
                                .requestMatchers("/api/v1/integrations/bullhorn", "/api/v1/integrations/bullhorn/**")
                                .hasAnyRole(Role.TENANT_ADMIN.name(), Role.SUPER_ADMIN.name())
                                // Anything not listed above is closed until it is given its roles.
                                .anyRequest()
                                .denyAll());
        return http.build();
    }
}
