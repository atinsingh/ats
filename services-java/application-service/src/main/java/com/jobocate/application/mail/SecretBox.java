package com.jobocate.application.mail;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Base64;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * AES-256-GCM envelope for secrets kept in the database (IATS-273: each agency's DKIM private key),
 * the same construction as the Microsoft 365 token cipher. The key comes from {@code JOBOCATE_MAIL_KEY}
 * and is derived per purpose. The row it belongs to is bound in as associated data, so a ciphertext
 * copied onto another firm's row does not decrypt.
 */
final class SecretBox {

    private static final SecureRandom RANDOM = new SecureRandom();
    private final SecretKeySpec aes;

    SecretBox(byte[] key, String purpose) {
        if (key == null || key.length < 32) throw new IllegalArgumentException("The mail key must be at least 32 bytes");
        try {
            Mac m = Mac.getInstance("HmacSHA256");
            m.init(new SecretKeySpec(key, "HmacSHA256"));
            this.aes = new SecretKeySpec(m.doFinal(purpose.getBytes(StandardCharsets.UTF_8)), "AES");
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    String seal(byte[] plain, String boundTo) {
        try {
            byte[] iv = new byte[12];
            RANDOM.nextBytes(iv);
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, aes, new GCMParameterSpec(128, iv));
            c.updateAAD(boundTo.getBytes(StandardCharsets.UTF_8));
            byte[] ct = c.doFinal(plain);
            return "v1:" + Base64.getEncoder().encodeToString(ByteBuffer.allocate(iv.length + ct.length).put(iv).put(ct).array());
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    byte[] open(String sealed, String boundTo) throws GeneralSecurityException {
        if (sealed == null || !sealed.startsWith("v1:")) throw new GeneralSecurityException("Unknown secret format");
        byte[] all = Base64.getDecoder().decode(sealed.substring(3));
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, aes, new GCMParameterSpec(128, all, 0, 12));
        c.updateAAD(boundTo.getBytes(StandardCharsets.UTF_8));
        return c.doFinal(all, 12, all.length - 12);
    }
}
