package com.jobocate.notification.infrastructure.email;

import com.jobocate.notification.application.EmailDispatcher;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Default email dispatcher used in dev / CI / unit tests. Logs the message
 * and pretends delivery succeeded. Replace with an SMTP/SaaS-backed
 * implementation in {@code production} profile.
 */
@Configuration
public class LoggingEmailDispatcher {

    private static final Logger log = LoggerFactory.getLogger(LoggingEmailDispatcher.class);

    /** "jordan.example@acme.test" -> "j***@acme.test"; anything else -> "***". */
    static String maskEmail(String email) {
        if (email == null) return "***";
        int at = email.indexOf('@');
        if (at < 1 || at == email.length() - 1) return "***";
        return email.charAt(0) + "***" + email.substring(at);
    }

    @Bean
    @ConditionalOnMissingBean(EmailDispatcher.class)
    public EmailDispatcher logOnlyEmailDispatcher() {
        return msg -> {
            String providerId = "log-" + UUID.randomUUID();
            log.info(
                    "[email/log] to={} providerId={} correlationId={}",
                    // Logs are kept longer and read more widely than the vault: never the full address.
                    maskEmail(msg.toEmail()),
                    providerId,
                    msg.correlationId());
            return EmailDispatcher.DispatchResult.ok(providerId);
        };
    }
}
