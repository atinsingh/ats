package com.jobocate.candidate.infrastructure.config;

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
                                .requestMatchers("/internal/**")
                                .hasRole(Role.SUPER_ADMIN.name())
                                .requestMatchers("/api/v1/me/**", "/api/v1/candidates/me/**")
                                .hasRole(Role.CANDIDATE.name())
                                // IATS-246: erasing, exporting a full dossier and declining a
                                // request are for the firm's admins; recruiters log and track them.
                                .requestMatchers(HttpMethod.POST, "/api/v1/privacy/requests/*/erase", "/api/v1/privacy/requests/*/decline", "/api/v1/privacy/retention/purge")
                                .hasAnyRole(Role.TENANT_ADMIN.name(), Role.COMPLIANCE_ADMIN.name(), Role.SUPER_ADMIN.name())
                                .requestMatchers(HttpMethod.GET, "/api/v1/privacy/requests/*/export")
                                .hasAnyRole(Role.TENANT_ADMIN.name(), Role.COMPLIANCE_ADMIN.name(), Role.SUPER_ADMIN.name())
                                .requestMatchers(HttpMethod.PUT, "/api/v1/privacy/retention")
                                .hasAnyRole(Role.TENANT_ADMIN.name(), Role.COMPLIANCE_ADMIN.name(), Role.SUPER_ADMIN.name())
                                .requestMatchers("/api/v1/privacy/**")
                                .hasAnyRole(
                                        Role.RECRUITER.name(),
                                        Role.TENANT_ADMIN.name(),
                                        Role.COMPLIANCE_ADMIN.name(),
                                        Role.SUPER_ADMIN.name())
                                .requestMatchers("/api/v1/candidates/**", "/api/v1/imports/**", "/api/v1/fit/**", "/api/v1/reports/**")
                                .hasAnyRole(
                                        Role.RECRUITER.name(),
                                        Role.HIRING_MANAGER.name(),
                                        Role.TENANT_ADMIN.name(),
                                        Role.SUPER_ADMIN.name())
                                .anyRequest()
                                .authenticated());
        return http.build();
    }
}
