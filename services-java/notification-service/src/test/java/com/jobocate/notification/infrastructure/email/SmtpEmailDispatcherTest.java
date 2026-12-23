package com.jobocate.notification.infrastructure.email;

import static org.assertj.core.api.Assertions.assertThat;

import com.icegreen.greenmail.junit5.GreenMailExtension;
import com.icegreen.greenmail.util.GreenMailUtil;
import com.icegreen.greenmail.util.ServerSetupTest;
import com.jobocate.notification.application.EmailDispatcher;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeMultipart;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;

class SmtpEmailDispatcherTest {

    @RegisterExtension
    static GreenMailExtension smtp = new GreenMailExtension(ServerSetupTest.SMTP);

    private SmtpEmailDispatcher dispatcher() {
        return new SmtpEmailDispatcher(new SmtpEmailDispatcher.Settings(
                "127.0.0.1", ServerSetupTest.SMTP.getPort(), null, null, SmtpEmailDispatcher.StartTls.OFF,
                "no-reply@insyght.test", 5000));
    }

    @Test
    void sendsAttachmentsAndCustomHeaders() throws Exception {
        var r = dispatcher().send(new EmailDispatcher.EmailMessage(
                "client@example.test", "Dana Client", "Candidate for Senior Welder", null, "Please see attached.", "c-1",
                "sam@reply.acme.test", "s-abc@reply.acme.test", Map.of("X-Insyght-Thread", "t-1"),
                List.of(new EmailDispatcher.Attachment("cv.pdf", "application/pdf", "%PDF-1.4 dummy".getBytes(StandardCharsets.US_ASCII)))));
        assertThat(r.success()).isTrue();
        MimeMessage got = smtp.getReceivedMessages()[0];
        assertThat(got.getHeader("X-Insyght-Thread")[0]).isEqualTo("t-1");
        assertThat(got.getHeader("Reply-To")[0]).isEqualTo("s-abc@reply.acme.test");
        assertThat(((MimeMultipart) got.getContent()).getCount()).isEqualTo(2);
        assertThat(GreenMailUtil.getWholeMessage(got)).contains("cv.pdf");
    }

    @Test
    void refusesHeaderInjection() {
        var r = dispatcher().send(new EmailDispatcher.EmailMessage(
                "client@example.test", null, "Hi\r\nBcc: evil@x.test", null, "body", "c-2"));
        assertThat(r.success()).isFalse();
        var reserved = dispatcher().send(new EmailDispatcher.EmailMessage(
                "client@example.test", null, "Hi", null, "body", "c-3", null, null, Map.of("Bcc", "evil@x.test"), List.of()));
        assertThat(reserved.success()).isFalse();
        assertThat(smtp.getReceivedMessages()).isEmpty();
    }

    @Test
    void relaysAPreparedMessageByteForByte() throws Exception {
        String raw = "DKIM-Signature: v=1; a=rsa-sha256; d=acme.test; s=insyght1; h=from:to:subject; bh=abc; b=def\r\n"
                + "From: Sam <sam@reply.acme.test>\r\n"
                + "To: client@example.test\r\n"
                + "Subject:   spaced   subject\r\n"
                + "Message-ID: <m1@reply.acme.test>\r\n"
                + "MIME-Version: 1.0\r\n"
                + "Content-Type: text/plain; charset=UTF-8\r\n"
                + "\r\n"
                + ".a line that starts with a dot\r\n"
                + "body  with  spaces\r\n";
        var r = dispatcher().sendRaw(new EmailDispatcher.RawMessage(
                "bounce@reply.acme.test", List.of("client@example.test"), raw.getBytes(StandardCharsets.US_ASCII), "c-4"));
        assertThat(r.success()).isTrue();
        assertThat(r.providerMessageId()).isEqualTo("<m1@reply.acme.test>");
        MimeMessage got = smtp.getReceivedMessages()[0];
        String whole = GreenMailUtil.getWholeMessage(got);
        assertThat(whole).contains("Subject:   spaced   subject");
        assertThat(whole).contains("DKIM-Signature: v=1; a=rsa-sha256; d=acme.test; s=insyght1; h=from:to:subject; bh=abc; b=def");
        // GreenMail keeps the body without the final line break that ends SMTP DATA.
        assertThat(GreenMailUtil.getBody(got)).isEqualTo(".a line that starts with a dot\r\nbody  with  spaces");
    }
}
