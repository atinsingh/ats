package com.jobocate.notification.application;

import java.util.List;
import java.util.Map;

/**
 * Abstraction over the underlying mail provider. Swapping the provider is configuration only: the
 * SMTP implementation talks to any relay (IATS-273), and the log-only one is the default for
 * development and tests.
 */
public interface EmailDispatcher {

    DispatchResult send(EmailMessage message);

    /**
     * Relays a message that is already complete and signed (for example a submittal DKIM-signed with
     * the agency's own key in application-service). The bytes go out unchanged so the signature
     * still verifies. Providers that cannot relay raw bytes refuse.
     */
    default DispatchResult sendRaw(RawMessage message) {
        return DispatchResult.fail("This mail provider cannot relay a prepared message");
    }

    record EmailMessage(
            String toEmail,
            String toName,
            String subject,
            String htmlBody,
            String textBody,
            String correlationId,
            String fromEmail,
            String replyTo,
            Map<String, String> headers,
            List<Attachment> attachments) {

        /** A plain notification: the provider's default From, no extra headers, no attachments. */
        public EmailMessage(
                String toEmail,
                String toName,
                String subject,
                String htmlBody,
                String textBody,
                String correlationId) {
            this(toEmail, toName, subject, htmlBody, textBody, correlationId, null, null, Map.of(), List.of());
        }

        public EmailMessage {
            headers = headers == null ? Map.of() : Map.copyOf(headers);
            attachments = attachments == null ? List.of() : List.copyOf(attachments);
        }
    }

    record Attachment(String filename, String contentType, byte[] content) {}

    /** A complete RFC 5322 message and its SMTP envelope. */
    record RawMessage(String envelopeFrom, List<String> recipients, byte[] content, String correlationId) {

        public RawMessage {
            recipients = recipients == null ? List.of() : List.copyOf(recipients);
        }
    }

    record DispatchResult(boolean success, String providerMessageId, String failureReason) {

        public static DispatchResult ok(String providerMessageId) {
            return new DispatchResult(true, providerMessageId, null);
        }

        public static DispatchResult fail(String reason) {
            return new DispatchResult(false, null, reason);
        }
    }
}
