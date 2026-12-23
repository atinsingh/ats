package com.jobocate.application.mail;

import jakarta.activation.DataHandler;
import jakarta.mail.Address;
import jakarta.mail.MessagingException;
import jakarta.mail.Session;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeBodyPart;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeMultipart;
import jakarta.mail.util.ByteArrayDataSource;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UnsupportedEncodingException;
import java.nio.charset.StandardCharsets;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.Properties;

/**
 * Builds the exact bytes of a message Insyght sends (IATS-273). Every header built from data goes
 * through {@link #oneLine} first, display names are encoded rather than pasted, and line ends are
 * CRLF throughout so the DKIM signature over these bytes matches what the relay sends.
 */
final class MailComposer {

    private static final Session SESSION = Session.getInstance(new Properties());

    record Attachment(String filename, String contentType, byte[] content) {}

    record Outgoing(
            String fromAddress,
            String fromName,
            String to,
            String toName,
            String replyTo,
            String subject,
            String text,
            String messageId,
            String inReplyTo,
            List<String> references,
            Map<String, String> extraHeaders,
            Attachment attachment) {}

    private MailComposer() {}

    static byte[] compose(Outgoing o) {
        try {
            MimeMessage msg = new FixedIdMessage(SESSION, oneLine(o.messageId()));
            msg.setFrom(address(o.fromAddress(), o.fromName()));
            msg.setRecipient(MimeMessage.RecipientType.TO, address(o.to(), o.toName()));
            // No Reply-To at all on the recruiter's no-reply copy: a reply then goes to From, which refuses it.
            if (o.replyTo() != null) msg.setReplyTo(new Address[] {address(o.replyTo(), null)});
            msg.setSubject(oneLine(o.subject()), "UTF-8");
            msg.setSentDate(new Date());
            if (o.inReplyTo() != null) msg.setHeader("In-Reply-To", oneLine(o.inReplyTo()));
            if (o.references() != null && !o.references().isEmpty()) {
                msg.setHeader("References", oneLine(String.join(" ", o.references())));
            }
            if (o.extraHeaders() != null) {
                for (Map.Entry<String, String> h : o.extraHeaders().entrySet()) msg.setHeader(h.getKey(), oneLine(h.getValue()));
            }
            String text = crlf(o.text() == null ? "" : o.text());
            if (o.attachment() == null) {
                msg.setText(text, "UTF-8");
            } else {
                MimeMultipart mixed = new MimeMultipart("mixed");
                MimeBodyPart body = new MimeBodyPart();
                body.setText(text, "UTF-8");
                mixed.addBodyPart(body);
                MimeBodyPart file = new MimeBodyPart();
                file.setDataHandler(new DataHandler(new ByteArrayDataSource(o.attachment().content(), oneLine(o.attachment().contentType()))));
                file.setFileName(oneLine(o.attachment().filename()));
                file.setDisposition(MimeBodyPart.ATTACHMENT);
                file.setHeader("Content-Transfer-Encoding", "base64");
                mixed.addBodyPart(file);
                msg.setContent(mixed);
            }
            msg.saveChanges();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            msg.writeTo(out);
            return crlf(out.toString(StandardCharsets.ISO_8859_1)).getBytes(StandardCharsets.ISO_8859_1);
        } catch (MessagingException | IOException e) {
            throw new IllegalArgumentException("The message could not be built", e);
        }
    }

    static InternetAddress address(String email, String name) throws UnsupportedEncodingException {
        String a = DomainNames.address(email);
        if (a == null) throw new IllegalArgumentException("Not an email address");
        InternetAddress ia = new InternetAddress();
        ia.setAddress(a);
        if (name != null && !name.isBlank()) ia.setPersonal(oneLine(name.strip()), StandardCharsets.UTF_8.name());
        return ia;
    }

    /** Header injection guard: CR or LF in a header built from data is refused, never cleaned. */
    static String oneLine(String value) {
        if (value == null) return null;
        if (value.indexOf('\r') >= 0 || value.indexOf('\n') >= 0) {
            throw new IllegalArgumentException("A line break is not allowed here");
        }
        return value;
    }

    static String crlf(String s) {
        return s.replace("\r\n", "\n").replace('\r', '\n').replace("\n", "\r\n");
    }

    /** Keeps the Message-ID Insyght chose, so replies can be matched to it. */
    private static final class FixedIdMessage extends MimeMessage {
        private final String id;

        FixedIdMessage(Session s, String id) {
            super(s);
            this.id = id;
        }

        @Override
        protected void updateMessageID() throws MessagingException {
            setHeader("Message-ID", id);
        }
    }
}
