package com.jobocate.application.mail;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class MailDomainRulesTest {

    @Test
    void spfMustNameTheRelayAsAWholeTerm() {
        assertThat(MailDomainService.spfHas("v=spf1 include:_spf.relay.net -all", "include:_spf.relay.net")).isTrue();
        assertThat(MailDomainService.spfHas("v=spf1 include:_spf.relay.net.evil -all", "include:_spf.relay.net")).isFalse();
        assertThat(MailDomainService.spfHas("include:_spf.relay.net", "include:_spf.relay.net")).isFalse();
    }

    @Test
    void dkimMustPublishExactlyOurKey() {
        assertThat(MailDomainService.dkimHas("v=DKIM1; k=rsa; p=ABC DEF", "ABCDEF")).isTrue();
        assertThat(MailDomainService.dkimHas("v=DKIM1; k=rsa; p=ABCDEFX", "ABCDEF")).isFalse();
        assertThat(MailDomainService.dkimHas("v=DKIM1; k=rsa; p=", "ABCDEF")).isFalse();
    }
}
