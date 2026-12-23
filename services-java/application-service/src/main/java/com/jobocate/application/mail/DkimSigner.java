package com.jobocate.application.mail;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.Signature;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Locale;

/**
 * DKIM signing (RFC 6376), rsa-sha256 with relaxed/relaxed canonicalisation, done by Insyght with the
 * agency's own key so the signature aligns with the agency's domain. The input must be the exact
 * bytes that will be relayed (CRLF line ends); the relay sends them unchanged, so what is signed is
 * what is sent. From is signed one extra time so a header added later breaks the signature.
 */
public final class DkimSigner {

    /** Signed when present, in this order. */
    static final List<String> SIGNED = List.of(
            "from", "reply-to", "to", "cc", "subject", "date", "message-id", "in-reply-to", "references",
            "mime-version", "content-type", "auto-submitted");

    private DkimSigner() {}

    /** The message with a DKIM-Signature header added on top. */
    public static byte[] sign(byte[] message, String domain, String selector, PrivateKey key, Instant now) {
        String raw = new String(message, StandardCharsets.ISO_8859_1);
        int split = raw.indexOf("\r\n\r\n");
        if (split < 0) throw new IllegalArgumentException("A message needs headers and a body");
        if (raw.replace("\r\n", "").indexOf('\n') >= 0 || raw.replace("\r\n", "").indexOf('\r') >= 0) {
            throw new IllegalArgumentException("Line ends must be CRLF before signing");
        }
        List<String[]> headers = headers(raw.substring(0, split + 2));
        String body = raw.substring(split + 4);

        List<String> names = new ArrayList<>();
        StringBuilder signedHeaders = new StringBuilder();
        for (String name : SIGNED) {
            String[] h = last(headers, name);
            if (h == null) continue;
            names.add(name);
            signedHeaders.append(relaxedHeader(h[0], h[1]));
        }
        if (!names.contains("from")) throw new IllegalArgumentException("A message to sign needs a From header");
        names.add("from"); // over-signed: an empty extra instance

        String value = "v=1; a=rsa-sha256; c=relaxed/relaxed; d=" + domain + "; s=" + selector
                + "; t=" + now.getEpochSecond() + "; h=" + String.join(":", names)
                + "; bh=" + Base64.getEncoder().encodeToString(sha256(relaxedBody(body))) + "; b=";
        try {
            Signature rsa = Signature.getInstance("SHA256withRSA");
            rsa.initSign(key);
            rsa.update(signedHeaders.toString().getBytes(StandardCharsets.ISO_8859_1));
            String own = relaxedHeader("DKIM-Signature", " " + value);
            rsa.update(own.substring(0, own.length() - 2).getBytes(StandardCharsets.ISO_8859_1));
            String b = Base64.getEncoder().encodeToString(rsa.sign());
            ByteArrayOutputStream out = new ByteArrayOutputStream(message.length + 600);
            out.writeBytes(("DKIM-Signature: " + value + b + "\r\n").getBytes(StandardCharsets.ISO_8859_1));
            out.writeBytes(message);
            return out.toByteArray();
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("DKIM signing failed", e);
        }
    }

    /** Header fields as [name, raw value after the colon], unfolding kept for canonicalisation. */
    static List<String[]> headers(String block) {
        List<String[]> out = new ArrayList<>();
        StringBuilder current = null;
        for (String line : block.split("\r\n", -1)) {
            if (line.isEmpty()) continue;
            if ((line.charAt(0) == ' ' || line.charAt(0) == '\t') && current != null) {
                current.append("\r\n").append(line);
            } else {
                if (current != null) out.add(field(current.toString()));
                current = new StringBuilder(line);
            }
        }
        if (current != null) out.add(field(current.toString()));
        return out;
    }

    private static String[] field(String f) {
        int colon = f.indexOf(':');
        if (colon < 1) throw new IllegalArgumentException("Malformed header");
        return new String[] {f.substring(0, colon), f.substring(colon + 1)};
    }

    private static String[] last(List<String[]> headers, String name) {
        for (int i = headers.size() - 1; i >= 0; i--) {
            if (headers.get(i)[0].trim().equalsIgnoreCase(name)) return headers.get(i);
        }
        return null;
    }

    /** RFC 6376 3.4.2. */
    static String relaxedHeader(String name, String value) {
        String v = value.replace("\r\n", "").replaceAll("[ \t]+", " ").strip();
        return name.trim().toLowerCase(Locale.ROOT) + ":" + v + "\r\n";
    }

    /** RFC 6376 3.4.4: whitespace runs to one space, none at line ends, no trailing empty lines. */
    static byte[] relaxedBody(String body) {
        String[] lines = body.split("\r\n", -1);
        int end = lines.length;
        while (end > 0 && lines[end - 1].replaceAll("[ \t]+$", "").isEmpty()) end--;
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < end; i++) {
            sb.append(lines[i].replaceAll("[ \t]+", " ").replaceAll(" $", "")).append("\r\n");
        }
        return sb.toString().getBytes(StandardCharsets.ISO_8859_1);
    }

    private static byte[] sha256(byte[] data) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(data);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }
}
