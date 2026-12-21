package com.jobocate.candidate.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

class CandidateSearchIndexTest {

    @Test
    void onlyPlainWordsCanReachTheQuery() {
        assertThat(CandidateSearchIndex.any(List.of("x' | 'y $q$; DROP TABLE a"))).isEqualTo("(('x'<->'y'<->'q'<->'drop'<->'table'<->'a'))");
        assertThat(CandidateSearchIndex.any(List.of("C++", "C#", "node.js"))).isEqualTo("(('cplusplus')|('csharp')|('node'<->'js'))");
        assertThat(CandidateSearchIndex.any(List.of("\u65e5\u672c", "!!"))).isNull();
    }

    @Test
    void asksForEverythingFirstThenOneFewerAtATime() {
        assertThat(CandidateSearchIndex.steps(List.of("a", "b", "c"), List.of("y")))
                .containsExactly("a&b&c&y", "(a&b&c)", "(a&b)|(a&c)|(b&c)", "a|b|c");
        // Twenty wishes: never thousands of combinations, and still ends with "any of them".
        List<String> many = IntStream.range(0, 20).mapToObj(i -> "w" + i).toList();
        List<String> steps = CandidateSearchIndex.steps(many, List.of());
        assertThat(steps).hasSize(3).last().asString().startsWith("w0|w1");
    }
}
