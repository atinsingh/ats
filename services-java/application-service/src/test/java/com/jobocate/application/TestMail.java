package com.jobocate.application;

import com.jobocate.application.mail.DnsResolver;
import com.jobocate.application.mail.MailRelay;
import com.jobocate.application.mail.ResumeFiles;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;

/** IATS-273: stand-ins for DNS, the SMTP relay and candidate-service's CV files. */
@TestConfiguration
public class TestMail {

    public record Relayed(String envelopeFrom, List<String> recipients, byte[] raw) {
        public String text() {
            return new String(raw, java.nio.charset.StandardCharsets.ISO_8859_1);
        }
    }

    public static final Map<String, List<String>> TXT = new ConcurrentHashMap<>();
    public static final Map<String, List<String>> MX = new ConcurrentHashMap<>();
    public static final List<Relayed> RELAYED = new CopyOnWriteArrayList<>();
    public static final Map<String, ResumeFiles.ResumeFile> CVS = new ConcurrentHashMap<>();
    public static volatile boolean relayDown = false;
    /** When true every DNS lookup fails (a resolver outage, not a missing record). */
    public static volatile boolean dnsDown = false;
    /** Names whose lookup fails (the rest answer). */
    public static final java.util.Set<String> DNS_DOWN_NAMES = ConcurrentHashMap.newKeySet();

    public static void cv(UUID tenant, UUID candidate, ResumeFiles.ResumeFile file) {
        CVS.put(tenant + ":" + candidate, file);
    }

    @Bean
    @Primary
    DnsResolver testDns() {
        return new DnsResolver() {
            @Override
            public List<String> txt(String name) throws DnsException {
                if (dnsDown || DNS_DOWN_NAMES.contains(name)) throw new DnsException("down", null);
                return TXT.getOrDefault(name, List.of());
            }

            @Override
            public List<String> mx(String name) throws DnsException {
                if (dnsDown || DNS_DOWN_NAMES.contains(name)) throw new DnsException("down", null);
                return MX.getOrDefault(name, List.of());
            }
        };
    }

    @Bean
    @Primary
    MailRelay testRelay() {
        return (envelopeFrom, recipients, raw, correlationId) -> {
            if (relayDown) throw new MailRelay.MailRelayException("down");
            RELAYED.add(new Relayed(envelopeFrom, List.copyOf(recipients), raw.clone()));
            return "test-" + RELAYED.size();
        };
    }

    @Bean
    @Primary
    ResumeFiles testResumes() {
        return (tenant, candidate, resumeId) -> Optional.ofNullable(CVS.get(tenant + ":" + candidate));
    }
}
