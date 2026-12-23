package com.jobocate.application.mail;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import org.junit.jupiter.api.Test;

class DomainNamesTest {

    private final DomainNames names = new DomainNames(List.of("insyght.app", "jobocate.com"));

    @Test
    void normalisesCaseTrailingDotAndUnicode() {
        assertThat(names.normalise(" Acme.CO.uk. ")).isEqualTo("acme.co.uk");
        assertThat(names.normalise("bücher.de")).isEqualTo("xn--bcher-kva.de");
    }

    @Test
    void refusesWildcardsIpsSingleLabelsAndJunk() {
        for (String bad : List.of("*.acme.com", "acme", "192.168.1.1", "[127.0.0.1]", "acme..com", "-acme.com",
                "acme-.com", "acme.com/x", "a@acme.com", "acme.com\r\nX: y", "", "acme.123",
                "a".repeat(64) + ".com", ("abcdefghij.").repeat(24) + "com", "localhost", "acme.local", "acme.test")) {
            assertThatThrownBy(() -> names.normalise(bad)).as(bad).isInstanceOf(IllegalArgumentException.class);
        }
    }

    @Test
    void refusesThePlatformsOwnDomainsAndTheirSubdomains() {
        assertThatThrownBy(() -> names.normalise("insyght.app")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> names.normalise("evil.INSYGHT.app")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> names.normalise("mail.jobocate.com")).isInstanceOf(IllegalArgumentException.class);
        assertThat(names.normalise("notinsyght.app")).isEqualTo("notinsyght.app");
    }

    @Test
    void addressesAreCheckedStrictly() {
        assertThat(DomainNames.address(" Dana@Client.Example ")).isEqualTo("dana@client.example");
        for (String bad : List.of("dana", "dana@", "@client.example", "a b@client.example", "dana@client.example\r\nBcc: x@y.z",
                "dana@client.example>", "<dana@client.example>", "dana@@client.example", "\"dana\"@client.example",
                "da..na@client.example")) {
            assertThat(DomainNames.address(bad)).as(bad).isNull();
        }
    }

    @Test
    void anAddressIsOnADomainOnlyWhenItsHostIsThatDomainOrBelowIt() {
        assertThat(DomainNames.onDomain("sam@acme.co.uk", "acme.co.uk")).isTrue();
        assertThat(DomainNames.onDomain("sam@uk.acme.co.uk", "acme.co.uk")).isTrue();
        assertThat(DomainNames.onDomain("sam@evilacme.co.uk", "acme.co.uk")).isFalse();
        assertThat(DomainNames.onDomain("sam@acme.co.uk.evil.com", "acme.co.uk")).isFalse();
    }
}
