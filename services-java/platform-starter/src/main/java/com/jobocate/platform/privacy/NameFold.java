package com.jobocate.platform.privacy;

import java.lang.Character.UnicodeScript;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * Name folding shared by every service (the IATS-271 shortlist mask rules, moved here for IATS-273):
 * typographic apostrophes and hyphens as plain ones, accents removed, invisible format characters
 * dropped, lower case, and Latin letters that do not decompose folded explicitly. Hangul stays
 * composed.
 *
 * <p>Also the erasure fingerprints ({@link Fingerprinter}): candidate-service puts keyed HMACs of a
 * person's folded name and email in the {@code candidate.erased} event, never the plain values, so
 * application-service can find mail that names them without the event carrying personal data.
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

    /** A folded word and the range of the original text it came from. */
    public record Token(String word, int start, int end) {}

    /** The folded words of a text. Same as {@link #tokens} without the source ranges. */
    public static List<String> words(String s) {
        return tokens(s).stream().map(Token::word).toList();
    }

    /**
     * The one tokenizer for names: the text is read in clusters (a character and the combining marks
     * after it, NFKC-composed, then folded). Letters and digits of the folded text make words;
     * anything else ends a word, except invisible format characters ({@code \p{Cf}}, such as a soft
     * hyphen or a zero-width space), which fold to nothing and stay inside the word.
     */
    public static List<Token> tokens(String s) {
        List<Token> out = new ArrayList<>();
        if (s == null) return out;
        StringBuilder word = new StringBuilder();
        int start = -1;
        int end = -1;
        int i = 0;
        while (i < s.length()) {
            int next = i + Character.charCount(s.codePointAt(i));
            while (next < s.length() && continues(s.codePointAt(next))) next += Character.charCount(s.codePointAt(next));
            StringBuilder piece = new StringBuilder();
            Normalizer.normalize(s.substring(i, next), Normalizer.Form.NFKC).codePoints().forEach(cp -> piece.append(foldCodePoint(cp)));
            for (int k = 0; k < piece.length(); ) {
                int cp = piece.codePointAt(k);
                if (wordChar(cp)) {
                    if (start < 0) start = i;
                    word.appendCodePoint(cp);
                    end = next;
                } else if (start >= 0) {
                    out.add(new Token(word.toString(), start, end));
                    word.setLength(0);
                    start = -1;
                }
                k += Character.charCount(cp);
            }
            i = next;
        }
        if (start >= 0) out.add(new Token(word.toString(), start, end));
        return out;
    }

    private static boolean wordChar(int cp) {
        int t = Character.getType(cp);
        return Character.isLetter(cp) || t == Character.DECIMAL_DIGIT_NUMBER || t == Character.LETTER_NUMBER
                || t == Character.OTHER_NUMBER;
    }

    /** Belongs to the character before it: a combining mark, or a Hangul vowel or final jamo. */
    private static boolean continues(int cp) {
        int type = Character.getType(cp);
        return type == Character.NON_SPACING_MARK || type == Character.COMBINING_SPACING_MARK
                || type == Character.ENCLOSING_MARK
                || (cp >= 0x1160 && cp <= 0x11FF) || (cp >= 0xD7B0 && cp <= 0xD7FF);
    }

    /**
     * A name is strong enough to erase mail on its own only with two or more words and six or more
     * folded letters. "Al Li" or "Madonna" could match strangers: those need an email match.
     */
    public static boolean strongName(List<String> words) {
        return words.size() >= 2 && String.join("", words).length() >= 6;
    }

    /**
     * Erasure fingerprints: HMAC-SHA256 with {@code JOBOCATE_ERASURE_KEY}, shared by candidate-service
     * and application-service and never sent anywhere. A fingerprint cannot be reversed without the
     * key, so the {@code candidate.erased} event carries no usable personal data. {@link #kid()} names
     * the key so a receiver with another key skips matching rather than matching nothing silently.
     */
    public static final class Fingerprinter {

        private final SecretKeySpec key;
        private final String kid;

        private Fingerprinter(byte[] key) {
            this.key = new SecretKeySpec(key, "HmacSHA256");
            this.kid = HexFormat.of().formatHex(sha256(key)).substring(0, 12);
        }

        /** Null when the key is missing, not base64, or shorter than 32 bytes. */
        public static Fingerprinter fromBase64(String base64) {
            if (base64 == null || base64.isBlank()) return null;
            byte[] k;
            try {
                k = Base64.getDecoder().decode(base64.trim());
            } catch (IllegalArgumentException e) {
                return null;
            }
            return k.length < 32 ? null : new Fingerprinter(k);
        }

        public String kid() {
            return kid;
        }

        /** A run of folded words (a full name, or the same number of words read from a text). */
        public String words(UUID tenant, List<String> words) {
            return mac("name|" + tenant + "|" + String.join(" ", words));
        }

        /** First and last folded word only, so "Jane Doe" also matches "Jane Marie Doe". */
        public String firstLast(UUID tenant, String first, String last) {
            return mac("first-last|" + tenant + "|" + first + " " + last);
        }

        /** An email address, trimmed and lower-cased; null when blank. */
        public String email(UUID tenant, String email) {
            if (email == null || email.isBlank()) return null;
            return mac("email|" + tenant + "|" + email.strip().toLowerCase(Locale.ROOT));
        }

        private String mac(String s) {
            try {
                Mac m = Mac.getInstance("HmacSHA256");
                m.init(key);
                return HexFormat.of().formatHex(m.doFinal(("insyght-erasure-v2|" + s).getBytes(StandardCharsets.UTF_8)));
            } catch (GeneralSecurityException e) {
                throw new IllegalStateException(e);
            }
        }
    }

    private static byte[] sha256(byte[] b) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(b);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
