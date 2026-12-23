package com.jobocate.application.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.List;
import org.junit.jupiter.api.Test;

/** IATS-273: the address scan is bounded, so no text can make erasure slow. */
class MailErasureScannerTest {

    private static List<String> found(String text) {
        return MailErasureScanner.addresses(text).stream().map(s -> text.substring(s.start(), s.end())).toList();
    }

    @Test
    void findsAddressesAroundEachAtSign() {
        assertThat(found("Mail <Jane.Doe+cv@Example.co.uk>, or j@x.org.")).containsExactly("Jane.Doe+cv@Example.co.uk", "j@x.org");
        assertThat(found("no address @ here, user@localhost, @x.org")).isEmpty();
    }

    @Test
    void hostileInputStaysLinearAndBounded() {
        String hostile = "a".repeat(200_000) + "@" + "b.".repeat(100_000) + "@@@" + "!".repeat(100_000) + "@c";
        long start = System.nanoTime();
        List<String> out = found(hostile);
        assertThat(Duration.ofNanos(System.nanoTime() - start)).isLessThan(Duration.ofSeconds(2));
        for (String a : out) {
            int at = a.indexOf('@');
            assertThat(at).isLessThanOrEqualTo(MailErasureScanner.MAX_LOCAL);
            assertThat(a.length() - at - 1).isLessThanOrEqualTo(MailErasureScanner.MAX_DOMAIN);
        }
    }

    @Test
    void redactionReplacesOverlappingSpansOnce() {
        String t = "We liked Jane Marie Doe";
        assertThat(MailErasureScanner.redact(t, List.of(new MailErasureScanner.Span(9, 23), new MailErasureScanner.Span(9, 13))))
                .isEqualTo("We liked [removed]");
    }

    private static List<String> variants(String text) {
        return MailErasureScanner.addressCandidates(text).stream().flatMap(List::stream)
                .map(s -> text.substring(s.start(), s.end())).toList();
    }

    @Test
    void candidatesDropLeadingPunctuationAndTrailingHyphensOrDots() {
        for (String t : List.of("\"jane@x.org\"", "'jane@x.org'", "*jane@x.org*", "_jane@x.org", "=jane@x.org", "/jane@x.org",
                "mail jane@x.org-", "mail jane@x.org.-", "(jane@x.org.)")) {
            assertThat(variants(t)).as(t).contains("jane@x.org");
        }
        assertThat(MailErasureScanner.addressCandidates("a@b-")).isEmpty();
    }

    @Test
    void theScannerTokenizesNamesExactlyLikeNameFold() throws Exception {
        String key = "dGVzdC1vbmx5LWVyYXN1cmUta2V5LTMyLWJ5dGVzLWxvbmch";
        com.jobocate.platform.privacy.NameFold.Fingerprinter f = com.jobocate.platform.privacy.NameFold.Fingerprinter.fromBase64(key);
        MailErasureScanner scanner = new MailErasureScanner(null, new com.fasterxml.jackson.databind.ObjectMapper(), key);
        java.util.UUID t = java.util.UUID.randomUUID();
        List<String> w = com.jobocate.platform.privacy.NameFold.words("Jane Doe");
        CandidateErasureService.Fingerprints fp = new CandidateErasureService.Fingerprints(f.kid(), f.words(t, w), 2,
                f.firstLast(t, "jane", "doe"), f.email(t, "jane.doe@x.org"), false);
        MailErasureScanner.Excluded none = new MailErasureScanner.Excluded(List.of(), false);
        for (String text : List.of("Ja\u00ADne D\u200Boe", "JANE\u2060 DOE", "Jane M. Doe", "jane.doe@x.org, Jane Doe")) {
            assertThat(scanner.find(t, text, fp, none).name()).as(text).isTrue();
        }
        String text = "Ask jane.doe@x.org about Ja\u00ADne Doe";
        MailErasureScanner.Found found = scanner.find(t, text, fp, none);
        assertThat(found.email()).isTrue();
        assertThat(found.name()).isTrue();
        // Only the address is redacted automatically; the name goes to review.
        assertThat(MailErasureScanner.redact(text, found.emails())).isEqualTo("Ask [removed] about Ja\u00ADne Doe");
        // A client's or firm's address that matches is reported as excluded, never as no match.
        MailErasureScanner.Found excluded = scanner.find(t, text, fp, new MailErasureScanner.Excluded(List.of("x.org"), false));
        assertThat(excluded.email()).isFalse();
        assertThat(excluded.excluded()).isTrue();
    }
}
