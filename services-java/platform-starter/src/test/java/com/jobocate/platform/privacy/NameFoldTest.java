package com.jobocate.platform.privacy;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class NameFoldTest {

    @Test
    void foldsAccentsApostrophesAndCaseLikeTheShortlistMask() {
        assertThat(NameFold.words("José O’Brien-Søren")).containsExactly("jose", "o", "brien", "soren");
        assertThat(NameFold.words("JOSE O'BRIEN SOREN")).containsExactly("jose", "o", "brien", "soren");
    }

    @Test
    void fingerprintsMatchAcrossSpellingsAndDifferByTenant() {
        UUID t = UUID.randomUUID();
        assertThat(NameFold.nameFingerprint(t, "José O’Brien"))
                .isEqualTo(NameFold.wordsFingerprint(t, List.of("jose", "o", "brien")));
        assertThat(NameFold.nameFingerprint(t, "José O’Brien")).isNotEqualTo(NameFold.nameFingerprint(UUID.randomUUID(), "José O’Brien"));
        assertThat(NameFold.emailFingerprint(t, " Jose@Example.org ")).isEqualTo(NameFold.emailFingerprint(t, "jose@example.org"));
        assertThat(NameFold.nameFingerprint(t, "  ")).isNull();
    }
}
