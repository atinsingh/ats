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

    /** The part after "bounces+". */
    String token(UUID tenant, UUID messageRow) {
        String id = messageRow.toString().replace("-", "");
        return id + "-" + mac(tenant, id);
    }

    /** The message a token names, or null when it is malformed or was not made for this tenant. */
    UUID verify(UUID tenant, String token) {
        if (token == null || token.length() != 49 || token.charAt(32) != '-' || !settings.enabled()) return null;
        String id = token.substring(0, 32);
        if (!id.matches("^[0-9a-f]{32}$")) return null;
        if (!MessageDigest.isEqual(mac(tenant, id).getBytes(StandardCharsets.US_ASCII),
                token.substring(33).getBytes(StandardCharsets.US_ASCII))) {
            return null;
        }
        return UUID.fromString(id.replaceFirst("(.{8})(.{4})(.{4})(.{4})(.{12})", "$1-$2-$3-$4-$5"));
    }

    private String mac(UUID tenant, String id) {
        try {
            Mac derive = Mac.getInstance("HmacSHA256");
            derive.init(new SecretKeySpec(settings.key(), "HmacSHA256"));
            Mac m = Mac.getInstance("HmacSHA256");
            m.init(new SecretKeySpec(derive.doFinal("mail-verp".getBytes(StandardCharsets.UTF_8)), "HmacSHA256"));
            byte[] d = m.doFinal((tenant + "|" + id).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(d).substring(0, 16);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }
}
