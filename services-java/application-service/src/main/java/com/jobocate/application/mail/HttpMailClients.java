package com.jobocate.application.mail;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpStatus;

/** Server-to-server calls with the internal token. Both fail closed and never log addresses or files. */
@Configuration
public class HttpMailClients {

    private static final Logger log = LoggerFactory.getLogger(HttpMailClients.class);
    private static final HttpClient HTTP = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(3)).followRedirects(HttpClient.Redirect.NEVER).build();

    @Bean
    MailRelay mailRelay(
            @Value("${jobocate.notification-service.internal-url:}") String baseUrl,
            @Value("${jobocate.internal-token:}") String token,
            ObjectMapper json) {
        String base = baseUrl == null ? "" : baseUrl.replaceAll("/+$", "");
        return (envelopeFrom, recipients, raw, correlationId) -> {
            if (base.isBlank()) throw new ApplicationException(ApplicationErrorCodes.MAIL_NOT_CONFIGURED,
                    HttpStatus.SERVICE_UNAVAILABLE, "The mail relay is not set up on this Insyght yet.");
            try {
                Map<String, Object> body = new LinkedHashMap<>();
                body.put("envelopeFrom", envelopeFrom);
                body.put("recipients", List.copyOf(recipients));
                body.put("raw", Base64.getEncoder().encodeToString(raw));
                body.put("correlationId", correlationId);
                HttpRequest req = HttpRequest.newBuilder(URI.create(base + "/internal/v1/mail/raw"))
                        .timeout(Duration.ofSeconds(30))
                        .header("Authorization", "Bearer " + token)
                        .header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofByteArray(json.writeValueAsBytes(body)))
                        .build();
                HttpResponse<String> res = HTTP.send(req, HttpResponse.BodyHandlers.ofString());
                if (res.statusCode() == 202) return json.readTree(res.body()).path("providerMessageId").asText("");
                log.warn("mail relay answered {} correlationId={}", res.statusCode(), correlationId);
            } catch (Exception e) {
                if (e instanceof InterruptedException) Thread.currentThread().interrupt();
                log.warn("mail relay could not be reached correlationId={}: {}", correlationId, e.getClass().getSimpleName());
            }
            throw new MailRelay.MailRelayException("The mail relay did not accept the message");
        };
    }

    @Bean
    ResumeFiles resumeFiles(
            @Value("${jobocate.candidate-service.internal-url:}") String baseUrl,
            @Value("${jobocate.internal-token:}") String token) {
        String base = baseUrl == null ? "" : baseUrl.replaceAll("/+$", "");
        return (tenantId, candidateId, resumeId) -> {
            if (base.isBlank()) throw unavailable();
            try {
                String q = resumeId == null ? "" : "?resumeId=" + resumeId;
                HttpRequest req = HttpRequest.newBuilder(URI.create(base + "/internal/v1/candidates/" + candidateId + "/resume-file" + q))
                        .timeout(Duration.ofSeconds(15))
                        .header("Authorization", "Bearer " + token)
                        .header("X-Jobocate-Tenant-Id", tenantId.toString())
                        .GET().build();
                HttpResponse<byte[]> res = HTTP.send(req, HttpResponse.BodyHandlers.ofByteArray());
                if (res.statusCode() == 404) return Optional.empty();
                if (res.statusCode() == 200) {
                    return Optional.of(new ResumeFiles.ResumeFile(
                            res.headers().firstValue("X-Resume-Filename").orElse("cv"),
                            res.headers().firstValue("Content-Type").orElse("application/octet-stream"),
                            res.body()));
                }
                log.warn("candidate-service answered {} for a CV file", res.statusCode());
            } catch (Exception e) {
                if (e instanceof InterruptedException) Thread.currentThread().interrupt();
                log.warn("candidate-service could not be asked for a CV file: {}", e.getClass().getSimpleName());
            }
            throw unavailable();
        };
    }

    private static ApplicationException unavailable() {
        return new ApplicationException(ApplicationErrorCodes.MAIL_SEND_FAILED, HttpStatus.SERVICE_UNAVAILABLE,
                "The CV could not be read, so nothing was sent. Try again, or send without the CV.");
    }
}
