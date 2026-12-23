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
}
