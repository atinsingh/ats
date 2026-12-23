package com.jobocate.notification.infrastructure.email;

import com.jobocate.notification.application.EmailDispatcher;
import jakarta.activation.DataHandler;
import jakarta.mail.Address;
import jakarta.mail.MessagingException;
import jakarta.mail.Session;
import jakarta.mail.Transport;
import jakarta.mail.internet.AddressException;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeBodyPart;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeMultipart;
import jakarta.mail.util.ByteArrayDataSource;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.io.UnsupportedEncodingException;
import java.nio.charset.StandardCharsets;
import java.util.Date;
import java.util.Map;
import java.util.Properties;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Sends through any SMTP relay (IATS-273). Host, port, credentials and STARTTLS come from the
 * environment, so changing provider is configuration only. Two paths:
 *
 * <ul>
 *   <li>{@link #send}: a notification built here, with optional From, Reply-To, extra headers and
 *       attachments. Every header value built from data is checked for CR and LF.
 *   <li>{@link #sendRaw}: a message already complete and DKIM-signed elsewhere. The bytes are
 *       written to the relay unchanged so the signature still verifies.
 * </ul>
 *
 * Never logs a body or a full address.
 */
public class SmtpEmailDispatcher implements EmailDispatcher {

    private static final Logger log = LoggerFactory.getLogger(SmtpEmailDispatcher.class);

    /** Headers a caller may not set: the dispatcher owns them, or they would change routing. */
    static final Set<String> RESERVED = Set.of(
            "from", "to", "cc", "bcc", "reply-to", "subject", "date", "message-id", "mime-version",
            "content-type", "content-transfer-encoding", "sender", "return-path", "dkim-signature");
    private static final Pattern HEADER_NAME = Pattern.compile("^[A-Za-z0-9][A-Za-z0-9-]{0,62}$");

    public record Settings(
            String host, int port, String username, String password, StartTls startTls, String defaultFrom,
            int timeoutMs) {}

    public enum StartTls { REQUIRED, OPTIONAL, OFF }

    private final Settings settings;

    public SmtpEmailDispatcher(Settings settings) {
        this.settings = settings;
    }

    @Override
    public DispatchResult send(EmailMessage m) {
        try {
            Session session = session(null);
            MimeMessage msg = new MimeMessage(session);
            String from = m.fromEmail() != null ? m.fromEmail() : settings.defaultFrom();
            msg.setFrom(address(from, null));
            msg.setRecipient(MimeMessage.RecipientType.TO, address(m.toEmail(), m.toName()));
            if (m.replyTo() != null) msg.setReplyTo(new Address[] {address(m.replyTo(), null)});
            msg.setSubject(oneLine(m.subject() == null ? "" : m.subject()), "UTF-8");
            msg.setSentDate(new Date());
            for (Map.Entry<String, String> h : m.headers().entrySet()) {
                String name = h.getKey();
                if (!HEADER_NAME.matcher(name).matches() || RESERVED.contains(name.toLowerCase())) {
                    return DispatchResult.fail("Header not allowed: " + name);
                }
                msg.setHeader(name, oneLine(h.getValue()));
            }
            MimeMultipart body = new MimeMultipart("alternative");
            MimeBodyPart text = new MimeBodyPart();
            text.setText(m.textBody() == null ? "" : m.textBody(), "UTF-8");
            body.addBodyPart(text);
            if (m.htmlBody() != null) {
                MimeBodyPart html = new MimeBodyPart();
                html.setContent(m.htmlBody(), "text/html; charset=UTF-8");
                body.addBodyPart(html);
            }
            if (m.attachments().isEmpty()) {
                msg.setContent(body);
            } else {
                MimeMultipart mixed = new MimeMultipart("mixed");
                MimeBodyPart wrapped = new MimeBodyPart();
                wrapped.setContent(body);
                mixed.addBodyPart(wrapped);
                for (Attachment a : m.attachments()) {
                    MimeBodyPart part = new MimeBodyPart();
                    part.setDataHandler(new DataHandler(new ByteArrayDataSource(a.content(), oneLine(a.contentType()))));
                    part.setFileName(oneLine(a.filename()));
                    mixed.addBodyPart(part);
                }
                msg.setContent(mixed);
            }
            msg.saveChanges();
            String id = msg.getMessageID();
            Transport.send(msg);
            log.info("[email/smtp] sent providerId={} correlationId={}", id, m.correlationId());
            return DispatchResult.ok(id);
        } catch (IllegalArgumentException e) {
            return DispatchResult.fail(e.getMessage());
        } catch (MessagingException | UnsupportedEncodingException e) {
            log.warn("[email/smtp] send failed correlationId={} reason={}", m.correlationId(), e.getClass().getSimpleName());
            return DispatchResult.fail("The mail relay did not accept the message");
        }
    }

    @Override
    public DispatchResult sendRaw(RawMessage m) {
        try {
            if (m.recipients().isEmpty()) return DispatchResult.fail("No recipients");
            Address[] to = new Address[m.recipients().size()];
            for (int i = 0; i < to.length; i++) to[i] = address(m.recipients().get(i), null);
            Session session = session(oneLine(m.envelopeFrom()));
            RawMimeMessage msg = new RawMimeMessage(session, m.content());
            try (Transport transport = session.getTransport("smtp")) {
                transport.connect();
                // Not Transport.send: that calls saveChanges(), which would rewrite signed headers.
                transport.sendMessage(msg, to);
            }
            String id = msg.getMessageID() != null ? msg.getMessageID() : "smtp-" + UUID.randomUUID();
            log.info("[email/smtp] relayed providerId={} recipients={} correlationId={}",
                    id, to.length, m.correlationId());
            return DispatchResult.ok(id);
        } catch (IllegalArgumentException e) {
            return DispatchResult.fail(e.getMessage());
        } catch (MessagingException | UnsupportedEncodingException e) {
            log.warn("[email/smtp] relay failed correlationId={} reason={}", m.correlationId(), e.getClass().getSimpleName());
            return DispatchResult.fail("The mail relay did not accept the message");
        }
    }

    private Session session(String envelopeFrom) {
        Properties p = new Properties();
        p.put("mail.transport.protocol", "smtp");
        p.put("mail.smtp.host", settings.host());
        p.put("mail.smtp.port", String.valueOf(settings.port()));
        p.put("mail.smtp.connectiontimeout", String.valueOf(settings.timeoutMs()));
        p.put("mail.smtp.timeout", String.valueOf(settings.timeoutMs()));
        p.put("mail.smtp.writetimeout", String.valueOf(settings.timeoutMs()));
        p.put("mail.smtp.starttls.enable", String.valueOf(settings.startTls() != StartTls.OFF));
        p.put("mail.smtp.starttls.required", String.valueOf(settings.startTls() == StartTls.REQUIRED));
        p.put("mail.smtp.ssl.checkserveridentity", "true");
        boolean auth = settings.username() != null && !settings.username().isBlank();
        p.put("mail.smtp.auth", String.valueOf(auth));
        if (envelopeFrom != null) p.put("mail.smtp.from", envelopeFrom);
        if (!auth) return Session.getInstance(p);
        return Session.getInstance(p, new jakarta.mail.Authenticator() {
            @Override
            protected jakarta.mail.PasswordAuthentication getPasswordAuthentication() {
                return new jakarta.mail.PasswordAuthentication(settings.username(), settings.password());
            }
        });
    }

    /** One address, strictly parsed; a display name is encoded, never pasted into the header. */
    static InternetAddress address(String email, String name) throws UnsupportedEncodingException {
        if (email == null || email.isBlank()) throw new IllegalArgumentException("Missing address");
        try {
            InternetAddress a = new InternetAddress(oneLine(email), true);
            if (a.isGroup() || a.getAddress().indexOf('@') < 1) throw new IllegalArgumentException("Invalid address");
            if (name != null && !name.isBlank()) a.setPersonal(oneLine(name), StandardCharsets.UTF_8.name());
            return a;
        } catch (AddressException e) {
            throw new IllegalArgumentException("Invalid address");
        }
    }

    /** Header injection guard: a value with CR or LF is refused, not cleaned up. */
    static String oneLine(String value) {
        if (value == null) return null;
        if (value.indexOf('\r') >= 0 || value.indexOf('\n') >= 0) {
            throw new IllegalArgumentException("A header value cannot contain a line break");
        }
        return value;
    }

    /** Parsed for its headers, but written to the relay byte for byte. */
    static final class RawMimeMessage extends MimeMessage {
        private final byte[] raw;

        RawMimeMessage(Session session, byte[] raw) throws MessagingException {
            super(session, new ByteArrayInputStream(raw));
            this.raw = raw.clone();
        }

        @Override
        public void writeTo(OutputStream os) throws IOException {
            os.write(raw);
        }

        @Override
        public void writeTo(OutputStream os, String[] ignoreList) throws IOException {
            os.write(raw);
        }
    }
}
