package com.jobocate.candidate.application;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.TreeSet;

/**
 * Bottom-k MinHash sketch of a resume's text (IATS-223). Words are lower-cased letters and digits;
 * shingles are 5 words long; the sketch keeps the 64 smallest 64-bit hashes. Two texts that share
 * most shingles share most of their sketch, however the file was re-saved, re-formatted or lightly
 * edited. Short texts get no sketch: too little to compare fairly.
 */
public final class TextSketch {

    public static final int K = 64;
    static final int SHINGLE = 5;
    /** Fewer words than this and the text is not sketched (a short profile is not "copied"). */
    static final int MIN_WORDS = 80;

    private TextSketch() {}

    public static List<Long> of(String text) {
        if (text == null) return List.of();
        String[] words = text.toLowerCase(Locale.ROOT).split("[^\\p{L}\\p{Nd}]+");
        List<String> w = new ArrayList<>(words.length);
        for (String s : words) if (!s.isEmpty()) w.add(s);
        if (w.size() < MIN_WORDS) return List.of();
        TreeSet<Long> smallest = new TreeSet<>();
        for (int i = 0; i + SHINGLE <= w.size(); i++) {
            long h = fnv1a(String.join(" ", w.subList(i, i + SHINGLE)));
            if (smallest.size() < K) {
                smallest.add(h);
            } else if (h < smallest.last() && !smallest.contains(h)) {
                smallest.pollLast();
                smallest.add(h);
            }
        }
        return new ArrayList<>(smallest);
    }

    /** Estimated Jaccard similarity of two sketches (bottom-k of the union, shared by both). */
    public static double similarity(List<Long> a, List<Long> b) {
        if (a.isEmpty() || b.isEmpty()) return 0;
        TreeSet<Long> union = new TreeSet<>(a);
        union.addAll(b);
        TreeSet<Long> sa = new TreeSet<>(a);
        TreeSet<Long> sb = new TreeSet<>(b);
        int k = Math.min(K, union.size());
        int shared = 0, seen = 0;
        for (Long h : union) {
            if (seen++ >= k) break;
            if (sa.contains(h) && sb.contains(h)) shared++;
        }
        return (double) shared / k;
    }

    static long fnv1a(String s) {
        long h = 0xcbf29ce484222325L;
        for (byte b : s.getBytes(StandardCharsets.UTF_8)) {
            h ^= (b & 0xff);
            h *= 0x100000001b3L;
        }
        // Mix the bits so the bottom-k pick is spread evenly.
        h ^= (h >>> 33);
        h *= 0xff51afd7ed558ccdL;
        h ^= (h >>> 33);
        return h;
    }
}
