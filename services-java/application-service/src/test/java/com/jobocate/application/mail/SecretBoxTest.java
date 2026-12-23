package com.jobocate.application.mail;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import org.junit.jupiter.api.Test;

class SecretBoxTest {

    private final SecretBox box = new SecretBox("0123456789abcdef0123456789abcdef".getBytes(StandardCharsets.US_ASCII), "p");

    @Test
    void opensOnlyForTheRowItWasSealedFor() throws Exception {
        String sealed = box.seal("secret".getBytes(StandardCharsets.UTF_8), "tenant-a|row-1");
        assertThat(sealed).doesNotContain("secret");
        assertThat(new String(box.open(sealed, "tenant-a|row-1"), StandardCharsets.UTF_8)).isEqualTo("secret");
        assertThatThrownBy(() -> box.open(sealed, "tenant-b|row-1")).isInstanceOf(GeneralSecurityException.class);
        SecretBox other = new SecretBox("0123456789abcdef0123456789abcdef".getBytes(StandardCharsets.US_ASCII), "q");
        assertThatThrownBy(() -> other.open(sealed, "tenant-a|row-1")).isInstanceOf(GeneralSecurityException.class);
    }

    @Test
    void aRotatedKeyStillOpensOldValuesUntilTheyAreResealed() throws Exception {
        byte[] oldKey = "0123456789abcdef0123456789abcdef".getBytes(StandardCharsets.US_ASCII);
        byte[] newKey = "fedcba9876543210fedcba9876543210".getBytes(StandardCharsets.US_ASCII);
        String sealedOld = new SecretBox(oldKey, "p").seal("dkim".getBytes(StandardCharsets.UTF_8), "t|1");
        assertThat(sealedOld).startsWith("v2:");
        SecretBox rotated = new SecretBox(newKey, oldKey, "p");
        assertThat(rotated.current(sealedOld)).isFalse();
        assertThat(new String(rotated.open(sealedOld, "t|1"), StandardCharsets.UTF_8)).isEqualTo("dkim");
        String resealed = rotated.seal("dkim".getBytes(StandardCharsets.UTF_8), "t|1");
        assertThat(rotated.current(resealed)).isTrue();
        assertThatThrownBy(() -> new SecretBox(oldKey, "p").open(resealed, "t|1")).isInstanceOf(GeneralSecurityException.class);
        assertThatThrownBy(() -> new SecretBox(newKey, "p").open(sealedOld, "t|1")).isInstanceOf(GeneralSecurityException.class);
    }
}
