package com.jobocate.notification.infrastructure.email;

import com.jobocate.notification.application.EmailDispatcher;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Chooses the mail provider. With {@code JOBOCATE_SMTP_HOST} set, mail goes through that SMTP relay
 * (IATS-273; Mailpit locally). Without it, the log-only dispatcher used in dev, CI and unit tests
 * logs the message and pretends delivery succeeded.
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
    public EmailDispatcher emailDispatcher(
            @Value("${jobocate.mail.smtp.host:}") String host,
            @Value("${jobocate.mail.smtp.port:587}") int port,
            @Value("${jobocate.mail.smtp.username:}") String username,
            @Value("${jobocate.mail.smtp.password:}") String password,
            @Value("${jobocate.mail.smtp.starttls:REQUIRED}") String startTls,
            @Value("${jobocate.mail.smtp.from:no-reply@localhost}") String from,
            @Value("${jobocate.mail.smtp.timeout-ms:15000}") int timeoutMs) {
        if (host != null && !host.isBlank()) {
            log.info("[email] SMTP relay {}:{} starttls={}", host, port, startTls);
            return new SmtpEmailDispatcher(new SmtpEmailDispatcher.Settings(
                    host.trim(), port, username, password,
                    SmtpEmailDispatcher.StartTls.valueOf(startTls.trim().toUpperCase()), from, timeoutMs));
        }
        return logOnlyEmailDispatcher();
    }

    static EmailDispatcher logOnlyEmailDispatcher() {
        return new EmailDispatcher() {
            @Override
            public DispatchResult send(EmailMessage msg) {
                String providerId = "log-" + UUID.randomUUID();
                log.info(
                        "[email/log] to={} providerId={} correlationId={}",
                        // Logs are kept longer and read more widely than the vault: never the full address.
                        maskEmail(msg.toEmail()),
                        providerId,
                        msg.correlationId());
                return DispatchResult.ok(providerId);
            }

            @Override
            public DispatchResult sendRaw(RawMessage msg) {
                String providerId = "log-" + UUID.randomUUID();
                log.info("[email/log] raw recipients={} bytes={} providerId={} correlationId={}",
                        msg.recipients().size(), msg.content().length, providerId, msg.correlationId());
                return DispatchResult.ok(providerId);
            }
        };
    }
}
