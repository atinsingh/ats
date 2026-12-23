package com.jobocate.candidate.application;

import static org.assertj.core.api.Assertions.assertThat;

import com.jobocate.platform.privacy.NameFold;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** IATS-273: what candidate.erased carries so application-service can find mail naming the person. */
class ErasureFingerprintsTest {

    static final NameFold.Fingerprinter F = NameFold.Fingerprinter.fromBase64("dGVzdC1vbmx5LWVyYXN1cmUta2V5LTMyLWJ5dGVzLWxvbmch");

    @Test
    void aFullNameGivesKeyedNameFirstLastAndEmailFingerprintsNeverTheValues() {
        UUID t = UUID.randomUUID();
        Map<String, Object> p = PrivacyService.fingerprints(F, t, "Jane Marie Doe", "Jane.Doe@Example.org");
        assertThat(p).containsEntry("fingerprint_kid", F.kid()).containsEntry("name_words", 3)
                .containsEntry("name_fingerprint", F.words(t, NameFold.words("Jane Marie Doe")))
                .containsEntry("first_last_fingerprint", F.firstLast(t, "jane", "doe"))
                .containsEntry("email_fingerprint", F.email(t, "jane.doe@example.org"))
                .doesNotContainKey("name_weak");
        assertThat(p.toString().toLowerCase()).doesNotContain("jane").doesNotContain("doe@");
    }

    @Test
    void aShortOrOneWordNameSendsNoNameFingerprint() {
        UUID t = UUID.randomUUID();
        Map<String, Object> p = PrivacyService.fingerprints(F, t, "Madonna", "m@example.org");
        assertThat(p).containsEntry("name_weak", true).doesNotContainKeys("name_fingerprint", "first_last_fingerprint", "name_words")
                .containsKey("email_fingerprint");
        assertThat(PrivacyService.fingerprints(F, t, "Al Li", null)).containsEntry("name_weak", true).doesNotContainKey("email_fingerprint");
    }

    @Test
    void withoutTheKeyNoFingerprintsAreSent() {
        assertThat(PrivacyService.fingerprints(null, UUID.randomUUID(), "Jane Doe", "jane@example.org")).isEmpty();
    }
}
