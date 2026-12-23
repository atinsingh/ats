package com.jobocate.application.mail;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/**
 * The JDK's DNS provider returns a TXT record's character-strings joined by spaces, quoting only
 * the strings that contain a space or a quote. A 2048-bit DKIM key never fits one 255-byte string,
 * so every real DKIM record arrives split (found running the gate-0 demo).
 */
class JndiDnsResolverTest {

    @Test
    void aSingleBareStringIsReturnedAsIs() {
        assertThat(JndiDnsResolver.joinTxt("v=spf1")).isEqualTo("v=spf1");
    }

    @Test
    void aSingleQuotedStringLosesItsQuotes() {
        assertThat(JndiDnsResolver.joinTxt("\"v=spf1 ip4:10.0.0.1 -all\"")).isEqualTo("v=spf1 ip4:10.0.0.1 -all");
    }

    @Test
    void aQuotedStringFollowedByABareOneIsJoinedWithoutTheSeparator() {
        // What the JDK returns for "v=DKIM1; k=rsa; p=AAAA" "BBBB": the second string has no space.
        assertThat(JndiDnsResolver.joinTxt("\"v=DKIM1; k=rsa; p=AAAA\" BBBB")).isEqualTo("v=DKIM1; k=rsa; p=AAAABBBB");
    }

    @Test
    void aBareStringFollowedByAQuotedOneIsJoined() {
        assertThat(JndiDnsResolver.joinTxt("AAAA \"BB CC\"")).isEqualTo("AAAABB CC");
    }

    @Test
    void severalStringsAreJoinedInOrder() {
        assertThat(JndiDnsResolver.joinTxt("\"p=AA\" BB \"CC DD\" EE")).isEqualTo("p=AABBCC DDEE");
    }

    @Test
    void escapedQuotesInsideAQuotedStringAreKept() {
        assertThat(JndiDnsResolver.joinTxt("\"a \\\"b\\\" c\"")).isEqualTo("a \"b\" c");
    }

    @Test
    void aSplitDkimRecordMatchesItsKey() {
        String key = "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAwdPIlTmn6bNa3NqVpyCXZ5ZYNJu";
        String record = "\"v=DKIM1; k=rsa; p=" + key.substring(0, 30) + "\" " + key.substring(30);
        assertThat(MailDomainService.dkimHas(JndiDnsResolver.joinTxt(record), key)).isTrue();
    }
}
