package com.jobocate.platform.privacy;

import java.lang.Character.UnicodeScript;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * Name folding shared by every service (the IATS-271 shortlist mask rules, moved here for IATS-273):
 * typographic apostrophes and hyphens as plain ones, accents removed, invisible format characters
 * dropped, lower case, and Latin letters that do not decompose folded explicitly. Hangul stays
 * composed.
 *
 * <p>Also the erasure fingerprints: candidate-service puts a salted SHA-256 of a person's folded
 * name and email in the {@code candidate.erased} event, never the plain values, so other services
 * can find mail that names them without the event carrying personal data.
 */
public final class NameFold {

    static final Map<Character, String> LATIN = Map.ofEntries(
            Map.entry('ø', "o"), Map.entry('ł', "l"), Map.entry('đ', "d"),
            Map.entry('ß', "ss"), Map.entry('æ', "ae"), Map.entry('œ', "oe"),
            Map.entry('ı', "i"), Map.entry('þ', "th"), Map.entry('ð', "d"),
            Map.entry('ħ', "h"), Map.entry('ŧ', "t"), Map.entry('ŀ', "l"));

    static final String APOSTROPHES = "\u2018\u2019\u201A\u201B\u02BC\u02BB\u2032\u0060\u00B4\uFF07";
    static final String HYPHENS = "\u2010\u2011\u2012\u2013\u2014\u2015\u2212\uFE58\uFE63\uFF0D";

    private NameFold() {}

    /** One composed code point, folded. */
    public static String foldCodePoint(int cp) {
        if (UnicodeScript.of(cp) == UnicodeScript.HANGUL) return new String(Character.toChars(cp));
        String k = new String(Character.toChars(cp));
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < k.length(); i++) {
            char c = k.charAt(i);
            if (APOSTROPHES.indexOf(c) >= 0) b.append('\'');
            else if (HYPHENS.indexOf(c) >= 0) b.append('-');
            else if (c == '\u00AD' || Character.getType(c) == Character.FORMAT) continue;
            else b.append(c);
        }
        String folded = Normalizer.normalize(b.toString(), Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "")
                .toLowerCase(Locale.ROOT);
        StringBuilder latin = new StringBuilder(folded.length());
        for (int i = 0; i < folded.length(); i++) {
            char c = folded.charAt(i);
            latin.append(LATIN.getOrDefault(c, String.valueOf(c)));
        }
        return latin.toString();
    }

    /** The folded words of a text (NFKC first), split at anything that is not a letter or digit. */
    public static List<String> words(String s) {
        if (s == null) return List.of();
        StringBuilder out = new StringBuilder();
        Normalizer.normalize(s, Normalizer.Form.NFKC).codePoints().forEach(cp -> out.append(foldCodePoint(cp)));
        List<String> words = new ArrayList<>();
        for (String w : out.toString().split("[^\\p{L}\\p{N}]+")) if (!w.isEmpty()) words.add(w);
        return words;
    }

    /** Fingerprint of a person's full name in a tenant, or null when it has no words. */
    public static String nameFingerprint(UUID tenant, String fullName) {
        List<String> w = words(fullName);
        return w.isEmpty() ? null : wordsFingerprint(tenant, w);
    }

    /** Fingerprint of a run of folded words, compared against {@link #nameFingerprint}. */
    public static String wordsFingerprint(UUID tenant, List<String> words) {
        return sha256("name|" + tenant + "|" + String.join(" ", words));
    }

    /** Fingerprint of an email address in a tenant, or null when blank. */
    public static String emailFingerprint(UUID tenant, String email) {
        if (email == null || email.isBlank()) return null;
        return sha256("email|" + tenant + "|" + email.strip().toLowerCase(Locale.ROOT));
    }

    private static String sha256(String s) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(("insyght-erasure-v1|" + s).getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
