package com.jobocate.platform.privacy;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class NameFoldTest {

    static final String KEY = Base64.getEncoder().encodeToString("test-only-erasure-key-32-bytes!!".getBytes(StandardCharsets.US_ASCII));
    static final String OTHER = Base64.getEncoder().encodeToString("another-test-erasure-key-32-byte".getBytes(StandardCharsets.US_ASCII));

    @Test
    void foldsAccentsApostrophesAndCaseLikeTheShortlistMask() {
        assertThat(NameFold.words("José O’Brien-Søren")).containsExactly("jose", "o", "brien", "soren");
        assertThat(NameFold.words("JOSE O'BRIEN SOREN")).containsExactly("jose", "o", "brien", "soren");
    }

    @Test
    void fingerprintsAreKeyedMatchAcrossSpellingsAndDifferByTenantAndKey() {
        NameFold.Fingerprinter f = NameFold.Fingerprinter.fromBase64(KEY);
        UUID t = UUID.randomUUID();
        assertThat(f.words(t, NameFold.words("José O’Brien"))).isEqualTo(f.words(t, List.of("jose", "o", "brien")));
        assertThat(f.words(t, List.of("jose", "o", "brien"))).isNotEqualTo(f.words(UUID.randomUUID(), List.of("jose", "o", "brien")));
        assertThat(f.words(t, List.of("jose"))).isNotEqualTo(NameFold.Fingerprinter.fromBase64(OTHER).words(t, List.of("jose")));
        assertThat(f.email(t, " Jose@Example.org ")).isEqualTo(f.email(t, "jose@example.org"));
        assertThat(f.firstLast(t, "jane", "doe")).isNotEqualTo(f.words(t, List.of("jane", "doe")));
        assertThat(f.kid()).hasSize(12).isNotEqualTo(NameFold.Fingerprinter.fromBase64(OTHER).kid());
        assertThat(f.email(t, " ")).isNull();
    }

    @Test
    void aMissingOrShortKeyGivesNoFingerprinter() {
        assertThat(NameFold.Fingerprinter.fromBase64(null)).isNull();
        assertThat(NameFold.Fingerprinter.fromBase64("not base64 !!")).isNull();
        assertThat(NameFold.Fingerprinter.fromBase64(Base64.getEncoder().encodeToString(new byte[16]))).isNull();
    }

    @Test
    void shortOrSingleWordNamesAreWeak() {
        assertThat(NameFold.strongName(NameFold.words("Jane Doe"))).isTrue();
        assertThat(NameFold.strongName(NameFold.words("Madonna"))).isFalse();
        assertThat(NameFold.strongName(NameFold.words("Al Li"))).isFalse();
    }

    @Test
    void tokensKeepSourceRangesAndInvisibleCharactersStayInsideWords() {
        String t = "Jo\u00ADs\u00E9 O\u2019Bri\u200Ben, Ma\u0301rta";
        List<NameFold.Token> tokens = NameFold.tokens(t);
        assertThat(tokens).extracting(NameFold.Token::word).containsExactly("jose", "o", "brien", "marta");
        assertThat(NameFold.words(t)).containsExactly("jose", "o", "brien", "marta");
        assertThat(t.substring(tokens.get(0).start(), tokens.get(0).end())).isEqualTo("Jo\u00ADs\u00E9");
        assertThat(t.substring(tokens.get(2).start(), tokens.get(2).end())).isEqualTo("Bri\u200Ben");
        assertThat(t.substring(tokens.get(3).start(), tokens.get(3).end())).isEqualTo("Ma\u0301rta");
    }
}
