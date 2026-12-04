package com.jobocate.candidate.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.Test;

/** IATS-223: the sketch finds mostly-copied text and ignores short or unrelated text. */
class TextSketchTest {

    private static String words(String seed, int n) {
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < n; i++) b.append(seed).append(i).append(' ');
        return b.toString();
    }

    @Test
    void shortTextIsNotSketched() {
        assertThat(TextSketch.of("Java developer in Toronto.")).isEmpty();
        assertThat(TextSketch.of(null)).isEmpty();
    }

    @Test
    void reformattedCopiesAreTheSameAndSmallEditsStayClose() {
        String base = words("w", 300);
        List<Long> a = TextSketch.of(base);
        assertThat(a).hasSize(TextSketch.K);
        assertThat(TextSketch.similarity(a, TextSketch.of(base.toUpperCase().replace(" ", "\n  ")))).isEqualTo(1.0);
        String edited = "Different Name, Different City. " + base.replace("w10 ", "x10 ").replace("w200 ", "x200 ");
        assertThat(TextSketch.similarity(a, TextSketch.of(edited))).isGreaterThanOrEqualTo(TextSketchIndex.SIMILAR);
    }

    @Test
    void unrelatedTextIsFarApart() {
        assertThat(TextSketch.similarity(TextSketch.of(words("a", 300)), TextSketch.of(words("b", 300)))).isLessThan(0.1);
    }
}
