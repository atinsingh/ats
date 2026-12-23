package com.jobocate.application.application;

import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import java.lang.Character.UnicodeScript;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.springframework.http.HttpStatus;

/**
 * IATS-271: takes a person's name out of free text for a client who sees people by initials only.
 *
 * <p>The name and the text are compared on a folded copy: NFKC, typographic apostrophes and hyphens
 * as plain ones, accents removed, invisible format characters dropped, lower case. Matches are mapped
 * back to the original text, which is otherwise left exactly as written. In spaced scripts only whole
 * words match; in scripts written without spaces, or where words take particles (Chinese, Japanese,
 * Korean, Thai and similar), any occurrence does. Latin letters that do not decompose (ø, ł, ß, æ)
 * are folded explicitly. Every match becomes the person's initials, once for a run of name words.
 */
final class NameMask {

    private static final Set<UnicodeScript> UNSPACED = EnumSet.of(
            UnicodeScript.HAN, UnicodeScript.HIRAGANA, UnicodeScript.KATAKANA, UnicodeScript.THAI,
            UnicodeScript.LAO, UnicodeScript.KHMER, UnicodeScript.MYANMAR, UnicodeScript.TIBETAN,
            UnicodeScript.HANGUL);

    /** Latin letters NFD does not split into a base letter and a mark. Applied after lower-casing. */
    private static final java.util.Map<Character, String> LATIN = java.util.Map.ofEntries(
            java.util.Map.entry('ø', "o"), java.util.Map.entry('ł', "l"), java.util.Map.entry('đ', "d"),
            java.util.Map.entry('ß', "ss"), java.util.Map.entry('æ', "ae"), java.util.Map.entry('œ', "oe"),
            java.util.Map.entry('ı', "i"), java.util.Map.entry('þ', "th"), java.util.Map.entry('ð', "d"),
            java.util.Map.entry('ħ', "h"), java.util.Map.entry('ŧ', "t"), java.util.Map.entry('ŀ', "l"));

    private static final String APOSTROPHES = "\u2018\u2019\u201A\u201B\u02BC\u02BB\u2032\u0060\u00B4\uFF07";
    private static final String HYPHENS = "\u2010\u2011\u2012\u2013\u2014\u2015\u2212\uFE58\uFE63\uFF0D";

    private NameMask() {}

    /** A folded copy and, for each of its characters, the original range it came from. */
    private record Folded(String text, int[] from, int[] to) {}

    /**
     * Folds text in normalisation clusters: a starting character and the marks or Hangul vowel and
     * final jamo after it. Each cluster is composed first (NFKC), so text that arrives decomposed
     * (NFD) folds the same as composed text. Hangul syllables stay composed; everything else is
     * folded. Every folded character remembers the original range of its cluster.
     */
    private static Folded fold(String s) {
        StringBuilder out = new StringBuilder();
        List<int[]> map = new ArrayList<>();
        int i = 0;
        while (i < s.length()) {
            int end = i + Character.charCount(s.codePointAt(i));
            while (end < s.length() && continues(s.codePointAt(end))) end += Character.charCount(s.codePointAt(end));
            String cluster = Normalizer.normalize(s.substring(i, end), Normalizer.Form.NFKC);
            StringBuilder piece = new StringBuilder();
            cluster.codePoints().forEach(cp -> piece.append(foldCodePoint(cp)));
            for (int k = 0; k < piece.length(); k++) {
                out.append(piece.charAt(k));
                map.add(new int[] {i, end});
            }
            i = end;
        }
        int[] from = new int[map.size()];
        int[] to = new int[map.size()];
        for (int k = 0; k < map.size(); k++) {
            from[k] = map.get(k)[0];
            to[k] = map.get(k)[1];
        }
        return new Folded(out.toString(), from, to);
    }

    /** Belongs to the cluster before it: a combining mark, or a Hangul vowel or final jamo. */
    private static boolean continues(int cp) {
        int type = Character.getType(cp);
        return type == Character.NON_SPACING_MARK || type == Character.COMBINING_SPACING_MARK
                || type == Character.ENCLOSING_MARK
                || (cp >= 0x1160 && cp <= 0x11FF) || (cp >= 0xD7B0 && cp <= 0xD7FF);
    }

    static String foldText(String s) {
        return fold(s).text();
    }

    /** One composed code point: Hangul kept as it is, anything else folded. */
    private static String foldCodePoint(int cp) {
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

    /**
     * The words to mask for one shortlist item: the name on record and, if the recruiter typed a
     * different one, that too. Both create and answer use this, so they always cover the same names.
     */
    static List<String> names(String onRecord, String typed) {
        List<String> out = new ArrayList<>();
        out.add(onRecord);
        if (typed != null && !typed.isBlank() && !typed.equals(onRecord)) out.add(typed);
        return out;
    }

    private static boolean unspaced(String term) {
        return term.codePoints().anyMatch(cp -> UNSPACED.contains(UnicodeScript.of(cp)));
    }

    private static boolean wordChar(char c) {
        return Character.isLetterOrDigit(c);
    }

    /**
     * What to look for: each name word folded, its parts split at hyphens and apostrophes (and the
     * word written without them, or with a space instead), and for
     * an unspaced script every run of two or more characters (a given name is not split off by a space).
     * A single letter is never a term on its own: in a spaced script it is an initial already, and in
     * an unspaced one it is too common (it is caught only inside the whole name written together).
     */
    static List<String> terms(List<String> names) {
        Set<String> out = new LinkedHashSet<>();
        for (String name : names) {
            if (name == null) continue;
            List<String> words = tokens(foldText(name));
            // In unspaced scripts a one-character word ("王 明") is too common to mask on its own; it
            // is caught only as part of the whole name written together ("王明").
            List<String> unspacedWords = words.stream().filter(NameMask::unspaced).toList();
            if (unspacedWords.size() > 1) out.add(String.join("", unspacedWords));
            for (String w : words) {
                List<String> candidates = new ArrayList<>();
                candidates.add(w);
                for (String part : w.split("['-]")) candidates.add(part);
                // "O'Brien" is also written "OBrien" or "O Brien"; "Anne-Marie" as "Annemarie".
                if (w.matches(".*['-].*")) {
                    candidates.add(w.replaceAll("['-]", ""));
                    candidates.add(w.replaceAll("['-]", " "));
                }
                for (String c : candidates) {
                    if (unspaced(c)) {
                        // Runs of two or more characters only: a single character is never a term.
                        for (int len = 2; len <= c.length(); len++) {
                            for (int at = 0; at + len <= c.length(); at++) out.add(c.substring(at, at + len));
                        }
                    } else if (c.replaceAll("['\\s-]", "").length() >= 2) {
                        out.add(c);
                    }
                }
            }
        }
        return new ArrayList<>(out);
    }

    /**
     * Name words, split at spaces, brackets and other punctuation (apostrophes and hyphens stay), and
     * where an unspaced script meets a spaced one: "김민수(Minsu)" is "김민수" and "minsu".
     */
    private static List<String> tokens(String folded) {
        List<String> out = new ArrayList<>();
        for (String word : folded.split("[^\\p{L}\\p{N}'-]+")) {
            StringBuilder run = new StringBuilder();
            Boolean was = null;
            for (int k = 0; k < word.length(); ) {
                int cp = word.codePointAt(k);
                boolean un = UNSPACED.contains(UnicodeScript.of(cp));
                if (was != null && un != was && run.length() > 0) {
                    out.add(run.toString());
                    run.setLength(0);
                }
                run.appendCodePoint(cp);
                was = un;
                k += Character.charCount(cp);
            }
            if (run.length() > 0) out.add(run.toString());
        }
        return out.stream().filter(t -> !t.replaceAll("['-]", "").isEmpty()).toList();
    }

    /** Refuses, with a reason, a name that cannot be taken out of text reliably. */
    static void check(List<String> names) {
        if (terms(names).isEmpty()) {
            throw new ApplicationException(ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.BAD_REQUEST,
                    "A person's name on record is too short to take out of the text reliably, so this "
                            + "client's shortlist cannot be shared by initials only. Fix the name on record first.");
        }
    }

    /** {@code names}: the name on record first, then any other name the firm used for the person. */
    static String mask(String text, List<String> names) {
        if (text == null || text.isEmpty() || names.isEmpty()) return text;
        String with = initials(names.get(0));
        Folded f = fold(text);
        List<int[]> ranges = new ArrayList<>();
        List<String> terms = terms(names);
        terms.sort(Comparator.comparingInt(String::length).reversed());
        for (String term : terms) {
            boolean anywhere = unspaced(term);
            for (int at = f.text().indexOf(term); at >= 0; at = f.text().indexOf(term, at + 1)) {
                int end = at + term.length();
                if (!anywhere && ((at > 0 && wordChar(f.text().charAt(at - 1)))
                        || (end < f.text().length() && wordChar(f.text().charAt(end))))) {
                    continue;
                }
                // Up to the next folded character, so marks and invisible characters dropped by the
                // fold go with the name.
                int origEnd = end < f.from().length ? f.from()[end] : text.length();
                ranges.add(new int[] {f.from()[at], Math.max(f.to()[end - 1], origEnd)});
            }
        }
        if (ranges.isEmpty()) return text;
        ranges.sort(Comparator.comparingInt((int[] r) -> r[0]));
        List<int[]> merged = new ArrayList<>();
        for (int[] r : ranges) {
            int[] last = merged.isEmpty() ? null : merged.get(merged.size() - 1);
            // Overlapping, touching or only whitespace apart: one run of the name, one set of initials.
            if (last != null && (r[0] <= last[1] || text.substring(last[1], r[0]).isBlank())) {
                last[1] = Math.max(last[1], r[1]);
            } else {
                merged.add(new int[] {r[0], r[1]});
            }
        }
        StringBuilder out = new StringBuilder(text);
        for (int k = merged.size() - 1; k >= 0; k--) out.replace(merged.get(k)[0], merged.get(k)[1], with);
        return out.toString();
    }

    /** "Dana Carter" is "D. C.": the first letter of the first and last word. */
    static String initials(String name) {
        // Composed first, so a decomposed Hangul name gives its syllable, not its first jamo.
        List<String> parts = name == null ? List.of()
                : List.of(Normalizer.normalize(name, Normalizer.Form.NFC).trim().split("\\s+")).stream()
                        .filter(w -> !w.isEmpty()).toList();
        if (parts.isEmpty()) return "";
        List<String> ends = parts.size() == 1 ? parts : List.of(parts.get(0), parts.get(parts.size() - 1));
        List<String> out = new ArrayList<>();
        for (String w : ends) {
            w.codePoints().filter(Character::isLetter).findFirst()
                    .ifPresent(c -> out.add(new String(Character.toChars(Character.toUpperCase(c))) + "."));
        }
        return String.join(" ", out);
    }
}
