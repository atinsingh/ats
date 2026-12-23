package com.jobocate.application.mail;

import java.util.ArrayList;
import java.util.Hashtable;
import java.util.List;
import java.util.Locale;
import javax.naming.NameNotFoundException;
import javax.naming.NamingEnumeration;
import javax.naming.NamingException;
import javax.naming.directory.Attribute;
import javax.naming.directory.Attributes;
import javax.naming.directory.InitialDirContext;
import org.springframework.stereotype.Component;

/** The JDK's DNS provider, with short timeouts. Names are checked by DomainNames before they get here. */
@Component
public class JndiDnsResolver implements DnsResolver {

    @Override
    public List<String> txt(String name) throws DnsException {
        List<String> out = new ArrayList<>();
        for (String r : lookup(name, "TXT")) out.add(joinTxt(r));
        return out;
    }

    @Override
    public List<String> mx(String name) throws DnsException {
        List<String> out = new ArrayList<>();
        for (String r : lookup(name, "MX")) {
            String[] parts = r.trim().split("\\s+");
            String host = parts[parts.length - 1].toLowerCase(Locale.ROOT);
            out.add(host.endsWith(".") ? host.substring(0, host.length() - 1) : host);
        }
        return out;
    }

    private static List<String> lookup(String name, String type) throws DnsException {
        Hashtable<String, String> env = new Hashtable<>();
        env.put("java.naming.factory.initial", "com.sun.jndi.dns.DnsContextFactory");
        env.put("com.sun.jndi.dns.timeout.initial", "2000");
        env.put("com.sun.jndi.dns.timeout.retries", "2");
        List<String> out = new ArrayList<>();
        try {
            InitialDirContext ctx = new InitialDirContext(env);
            try {
                Attributes attrs = ctx.getAttributes("dns:/" + name, new String[] {type});
                Attribute a = attrs.get(type);
                if (a == null) return out;
                NamingEnumeration<?> e = a.getAll();
                while (e.hasMore()) out.add(String.valueOf(e.next()));
            } finally {
                ctx.close();
            }
            return out;
        } catch (NameNotFoundException e) {
            return out;
        } catch (NamingException e) {
            throw new DnsException("DNS lookup failed", e);
        }
    }

    /** JNDI gives a TXT record as its quoted strings; DKIM keys are often split over several. */
    /**
     * Joins a TXT record's character-strings. The JDK returns them separated by single spaces and
     * quotes only the strings that contain a space or a quote, so a split DKIM key arrives as
     * {@code "v=DKIM1; k=rsa; p=AAAA" BBBB}. Every string, quoted or bare, is kept; the separators are
     * dropped.
     */
    static String joinTxt(String record) {
        String r = record.trim();
        StringBuilder sb = new StringBuilder();
        boolean in = false;
        for (int i = 0; i < r.length(); i++) {
            char c = r.charAt(i);
            if (c == '"') {
                in = !in;
            } else if (c == '\\' && in && i + 1 < r.length()) {
                sb.append(r.charAt(++i));
            } else if (in || !Character.isWhitespace(c)) {
                sb.append(c);
            }
        }
        return sb.toString();
    }
}
