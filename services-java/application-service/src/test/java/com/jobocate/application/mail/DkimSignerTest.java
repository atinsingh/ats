package com.jobocate.application.mail;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import org.apache.james.jdkim.DKIMVerifier;
import org.apache.james.jdkim.api.PublicKeyRecordRetriever;
import org.apache.james.jdkim.api.SignatureRecord;
import org.apache.james.jdkim.exceptions.FailException;
import org.junit.jupiter.api.Test;

/** Signatures are checked by Apache jDKIM, not by our own code. */
class DkimSignerTest {

    static final KeyPair KEYS = keys();

    static KeyPair keys() {
        try {
            KeyPairGenerator g = KeyPairGenerator.getInstance("RSA");
            g.initialize(2048);
            return g.generateKeyPair();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    static PublicKeyRecordRetriever dns(String expectSelector, String expectDomain) {
        String record = "v=DKIM1; k=rsa; p=" + Base64.getEncoder().encodeToString(KEYS.getPublic().getEncoded());
        return (method, selector, token) -> {
            if (!expectSelector.contentEquals(selector) || !expectDomain.contentEquals(token)) return List.of();
            return List.of(record);
        };
    }

    static List<SignatureRecord> verify(byte[] message) throws Exception {
        return new DKIMVerifier(dns("insyght202612", "acme-staffing.co.uk")).verify(new ByteArrayInputStream(message));
    }

    static byte[] composed(String subject, String body, MailComposer.Attachment file) {
        return MailComposer.compose(new MailComposer.Outgoing(
                "sam@reply.acme-staffing.co.uk", "Sam Lee (Acme)", "dana@client.example", "Dana Ó Client",
                "s-abc234@reply.acme-staffing.co.uk", subject, body, "<m1@reply.acme-staffing.co.uk>", null, List.of(),
                Map.of(), file));
    }

    @Test
    void aComposedSubmittalWithAnAttachmentVerifies() throws Exception {
        byte[] raw = composed("Candidate for Senior Welder — Café", "Hello Dana,\n\nPlease  see attached.   \n\n\n",
                new MailComposer.Attachment("cv.pdf", "application/pdf", "%PDF-1.4 dummy cv".getBytes(StandardCharsets.US_ASCII)));
        byte[] signed = DkimSigner.sign(raw, "acme-staffing.co.uk", "insyght202612", KEYS.getPrivate(), Instant.now());
        List<SignatureRecord> ok = verify(signed);
        assertThat(ok).hasSize(1);
        assertThat(ok.get(0).getDToken().toString()).isEqualTo("acme-staffing.co.uk");
        String headers = new String(signed, StandardCharsets.ISO_8859_1);
        assertThat(headers).startsWith("DKIM-Signature: v=1; a=rsa-sha256; c=relaxed/relaxed; d=acme-staffing.co.uk;");
        assertThat(headers).contains("h=from:reply-to:to:subject:date:message-id:mime-version:content-type:from;");
    }

    @Test
    void aChangedBodyOrAnAddedFromBreaksTheSignature() {
        byte[] signed = DkimSigner.sign(composed("Hi", "Original body", null), "acme-staffing.co.uk", "insyght202612",
                KEYS.getPrivate(), Instant.now());
        String s = new String(signed, StandardCharsets.ISO_8859_1);
        byte[] tampered = s.replace("Original body", "Changed body").getBytes(StandardCharsets.ISO_8859_1);
        assertThatThrownBy(() -> verify(tampered)).isInstanceOf(FailException.class);
        int split = s.indexOf("\r\n\r\n");
        byte[] extraFrom = (s.substring(0, split) + "\r\nFrom: evil@attacker.example" + s.substring(split))
                .getBytes(StandardCharsets.ISO_8859_1);
        assertThatThrownBy(() -> verify(extraFrom)).isInstanceOf(FailException.class);
    }

    @Test
    void headersBuiltFromDataCannotCarryALineBreak() {
        assertThatThrownBy(() -> composed("Hi\r\nBcc: evil@attacker.example", "x", null)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> MailComposer.compose(new MailComposer.Outgoing(
                "sam@reply.acme-staffing.co.uk", "Sam\nBcc: x@y.example", "dana@client.example", null, null, "Hi", "x",
                "<m2@reply.acme-staffing.co.uk>", null, List.of(), Map.of(), null))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> MailComposer.compose(new MailComposer.Outgoing(
                "sam@reply.acme-staffing.co.uk", null, "dana@client.example>\r\nBcc: <x@y.example", null, null, "Hi", "x",
                "<m3@reply.acme-staffing.co.uk>", null, List.of(), Map.of(), null))).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void relaxedBodyCanonicalisationFollowsTheRfcExample() {
        // RFC 6376 3.4.6: " C \r\nD \t E\r\n\r\n\r\n" becomes " C\r\nD E\r\n".
        assertThat(new String(DkimSigner.relaxedBody(" C \r\nD \t E\r\n\r\n\r\n"), StandardCharsets.US_ASCII))
                .isEqualTo(" C\r\nD E\r\n");
        assertThat(DkimSigner.relaxedHeader("SUBJect", " AbC\r\n  def ")).isEqualTo("subject:AbC def\r\n");
    }
}
