package com.jobocate.application.mail;

import com.ibm.icu.text.IDNA;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Strict checks for the domain names and addresses mail is built from (IATS-273). Domains are
 * normalised to lower-case ASCII (IDNA, punycode); wildcards, IP literals, single labels, reserved
 * names and the platform's own domains are refused. Addresses are a plain {@code local@domain}: no
 * display name, no quotes, no comments, no line breaks.
 */
public final class DomainNames {

    /** Room for "reply." and a DKIM selector label under the domain. */
    static final int MAX_DOMAIN = 200;
    private static final Pattern LABEL = Pattern.compile("^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$");
    private static final Pattern TLD = Pattern.compile("^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$");
    private static final Pattern LOCAL = Pattern.compile("^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$");
    private static final List<String> RESERVED_TLDS = List.of("test", "example", "invalid", "localhost", "local", "internal");

    private static final IDNA UTS46 = IDNA.getUTS46Instance(IDNA.NONTRANSITIONAL_TO_ASCII | IDNA.NONTRANSITIONAL_TO_UNICODE
            | IDNA.CHECK_BIDI | IDNA.CHECK_CONTEXTJ | IDNA.USE_STD3_RULES);

    private final List<String> platform;

    public DomainNames(List<String> platformDomains) {
        this.platform = platformDomains.stream().map(d -> d.trim().toLowerCase(Locale.ROOT)).filter(d -> !d.isEmpty()).toList();
    }

    /** The domain an agency may register, or IllegalArgumentException saying why not. */
    public String normalise(String input) {
        String d = ascii(input);
        if (d == null) throw new IllegalArgumentException("Enter a domain such as youragency.com");
        String[] labels = d.split("\\.", -1);
        if (RESERVED_TLDS.contains(labels[labels.length - 1])) {
            throw new IllegalArgumentException("That domain cannot receive real mail");
        }
        for (String p : platform) {
            if (d.equals(p) || d.endsWith("." + p)) {
                throw new IllegalArgumentException("Use your agency's own domain, not Insyght's");
            }
        }
        return d;
    }

    /** Lower-case ASCII form of a host name, or null when it is not a plain DNS name. */
    static String ascii(String input) {
        if (input == null) return null;
        String s = input.strip();
        if (s.endsWith(".")) s = s.substring(0, s.length() - 1);
        if (s.isEmpty() || s.length() > 253 || s.chars().anyMatch(c -> c <= ' ' || c == 0x7f)) return null;
        // UTS #46 nontransitional (as browsers and inbound-mail-service use): "straße.de" is
        // xn--strae-oqa.de, never strasse.de.
        IDNA.Info info = new IDNA.Info();
        String a = UTS46.nameToASCII(s, new StringBuilder(), info).toString().toLowerCase(Locale.ROOT);
        if (info.hasErrors()) return null;
        if (a.length() > MAX_DOMAIN) return null;
        String[] labels = a.split("\\.", -1);
        if (labels.length < 2) return null;
        for (String l : labels) if (!LABEL.matcher(l).matches()) return null;
        if (!TLD.matcher(labels[labels.length - 1]).matches()) return null;
        return a;
    }

    /** A plain lower-cased {@code local@domain}, or null. */
    public static String address(String input) {
        if (input == null) return null;
        String s = input.strip().toLowerCase(Locale.ROOT);
        if (s.length() > 254) return null;
        int at = s.indexOf('@');
        if (at < 1 || at != s.lastIndexOf('@') || at > 64) return null;
        String local = s.substring(0, at);
        if (!LOCAL.matcher(local).matches()) return null;
        String host = ascii(s.substring(at + 1));
        return host == null ? null : local + "@" + host;
    }

    /**
     * An inbound sender address as inbound-mail-service sends it: an ASCII (punycode) host only. A
     * non-ASCII host is refused rather than normalised a second time, so the address compared here is
     * the one DMARC was checked on.
     */
    public static String asciiAddress(String input) {
        if (input == null) return null;
        int at = input.lastIndexOf('@');
        if (at < 0 || input.substring(at + 1).chars().anyMatch(c -> c > 0x7e)) return null;
        return address(input);
    }

    /** True when the address's host is {@code domain} or one of its subdomains. */
    public static boolean onDomain(String address, String domain) {
        String a = address(address);
        if (a == null || domain == null) return false;
        String host = a.substring(a.indexOf('@') + 1);
        return host.equals(domain) || host.endsWith("." + domain);
    }
}
