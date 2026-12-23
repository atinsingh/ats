package com.jobocate.application.mail;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * AES-256-GCM envelope for secrets kept in the database (IATS-273: each agency's DKIM private key and
 * thread tokens). The key comes from {@code JOBOCATE_MAIL_KEY} and is derived per purpose. The row it
 * belongs to is bound in as associated data, so a ciphertext copied onto another firm's row does not
 * decrypt. Each value carries the id of the key that sealed it ({@code v2:<kid>:...}), so the key can
 * be rotated: {@code JOBOCATE_MAIL_KEY_PREVIOUS} still opens old values until MailKeyRotation reseals them.
 */
final class SecretBox {

    private static final SecureRandom RANDOM = new SecureRandom();
    private final SecretKeySpec current;
    private final String currentId;
    private final SecretKeySpec previous;
    private final String previousId;

    SecretBox(byte[] key, String purpose) {
        this(key, null, purpose);
    }

    SecretBox(byte[] key, byte[] previousKey, String purpose) {
        if (key == null || key.length < 32) throw new IllegalArgumentException("The mail key must be at least 32 bytes");
        this.current = derive(key, purpose);
        this.currentId = id(current);
        this.previous = previousKey == null || previousKey.length < 32 ? null : derive(previousKey, purpose);
        this.previousId = previous == null ? null : id(previous);
    }

    /** True when the value was sealed with the current key. */
    boolean current(String sealed) {
        return sealed != null && sealed.startsWith("v2:" + currentId + ":");
    }

    String seal(byte[] plain, String boundTo) {
        try {
            byte[] iv = new byte[12];
            RANDOM.nextBytes(iv);
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, current, new GCMParameterSpec(128, iv));
            c.updateAAD(boundTo.getBytes(StandardCharsets.UTF_8));
            byte[] ct = c.doFinal(plain);
            return "v2:" + currentId + ":"
                    + Base64.getEncoder().encodeToString(ByteBuffer.allocate(iv.length + ct.length).put(iv).put(ct).array());
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    byte[] open(String sealed, String boundTo) throws GeneralSecurityException {
        if (sealed == null) throw new GeneralSecurityException("No secret");
        if (sealed.startsWith("v2:")) {
            int colon = sealed.indexOf(':', 3);
            if (colon < 0) throw new GeneralSecurityException("Unknown secret format");
            String kid = sealed.substring(3, colon);
            SecretKeySpec key = kid.equals(currentId) ? current : kid.equals(previousId) ? previous : null;
            if (key == null) throw new GeneralSecurityException("Sealed with a key that is not configured");
            return decrypt(key, sealed.substring(colon + 1), boundTo);
        }
        if (sealed.startsWith("v1:")) {
            // Before key ids: try the current key, then the previous one.
            try {
                return decrypt(current, sealed.substring(3), boundTo);
            } catch (GeneralSecurityException e) {
                if (previous == null) throw e;
                return decrypt(previous, sealed.substring(3), boundTo);
            }
        }
        throw new GeneralSecurityException("Unknown secret format");
    }

    private static byte[] decrypt(SecretKeySpec key, String b64, String boundTo) throws GeneralSecurityException {
        byte[] all;
        try {
            all = Base64.getDecoder().decode(b64);
        } catch (IllegalArgumentException e) {
            throw new GeneralSecurityException("Malformed secret");
        }
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, all, 0, 12));
        c.updateAAD(boundTo.getBytes(StandardCharsets.UTF_8));
        return c.doFinal(all, 12, all.length - 12);
    }

    private static SecretKeySpec derive(byte[] key, String purpose) {
        try {
            Mac m = Mac.getInstance("HmacSHA256");
            m.init(new SecretKeySpec(key, "HmacSHA256"));
            return new SecretKeySpec(m.doFinal(purpose.getBytes(StandardCharsets.UTF_8)), "AES");
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    /** A short public id for a derived key, never the key itself. */
    private static String id(SecretKeySpec k) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-256").digest(k.getEncoded());
            return HexFormat.of().formatHex(d).substring(0, 12);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }
}
