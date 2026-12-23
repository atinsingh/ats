package com.jobocate.application.mail;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.stereotype.Component;

/**
 * IATS-273: VERP bounce addresses. Each message Insyght sends has the envelope sender
 * {@code bounces+<message id>-<mac>@reply.<domain>}, so a delivery report names the exact message and
 * tenant, and cannot be forged without the mail key.
 */
@Component
public class Verp {

    private final MailSettings settings;

    public Verp(MailSettings settings) {
        this.settings = settings;
    }

    /** What a bounce token names: the message, and whether it was the client's email or the recruiter's copy. */
    record Bounced(UUID messageRow, boolean copy) {}

    /** The part after "bounces+": {@code <id>-<c|k><mac>}, c for the client's email, k for the copy. */
    String token(UUID tenant, UUID messageRow, boolean copy) {
        String id = messageRow.toString().replace("-", "");
        String kind = copy ? "k" : "c";
        return id + "-" + kind + mac(settings.key(), tenant, id, kind);
    }

    /** What a token names, or null when it is malformed or was not made for this tenant. */
    Bounced verify(UUID tenant, String token) {
        if (token == null || token.length() != 50 || token.charAt(32) != '-' || !settings.enabled()) return null;
        String id = token.substring(0, 32);
        String kind = token.substring(33, 34);
        if (!id.matches("^[0-9a-f]{32}$") || !(kind.equals("c") || kind.equals("k"))) return null;
        byte[] given = token.substring(34).getBytes(StandardCharsets.US_ASCII);
        byte[] previous = settings.previousKey();
        boolean ok = MessageDigest.isEqual(mac(settings.key(), tenant, id, kind).getBytes(StandardCharsets.US_ASCII), given)
                // Mail sent before a JOBOCATE_MAIL_KEY rotation still has its bounces matched.
                || (previous != null
                    && MessageDigest.isEqual(mac(previous, tenant, id, kind).getBytes(StandardCharsets.US_ASCII), given));
        if (!ok) return null;
        return new Bounced(UUID.fromString(id.replaceFirst("(.{8})(.{4})(.{4})(.{4})(.{12})", "$1-$2-$3-$4-$5")),
                kind.equals("k"));
    }

    private static String mac(byte[] key, UUID tenant, String id, String kind) {
        try {
            Mac derive = Mac.getInstance("HmacSHA256");
            derive.init(new SecretKeySpec(key, "HmacSHA256"));
            Mac m = Mac.getInstance("HmacSHA256");
            m.init(new SecretKeySpec(derive.doFinal("mail-verp".getBytes(StandardCharsets.UTF_8)), "HmacSHA256"));
            byte[] d = m.doFinal((tenant + "|" + id + "|" + (kind.equals("k") ? "copy" : "client")).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(d).substring(0, 16);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }
}
