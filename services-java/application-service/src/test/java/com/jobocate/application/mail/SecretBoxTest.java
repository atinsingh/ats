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
}
