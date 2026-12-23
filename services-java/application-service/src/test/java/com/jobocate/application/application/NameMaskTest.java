package com.jobocate.application.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.jobocate.application.domain.ApplicationException;
import java.util.List;
import org.junit.jupiter.api.Test;

/** IATS-271: on an initials-only shortlist, a person's name never reaches the client in any spelling. */
class NameMaskTest {

    private static String mask(String text, String... names) {
        return NameMask.mask(text, List.of(names));
    }

    @Test
    void theWholeNameBecomesTheInitialsOnceAndEachPartOnItsOwn() {
        assertThat(mask("Dana Carter has led teams. DANA is free; carter's rate is $95.", "Dana Carter"))
                .isEqualTo("D. C. has led teams. D. C. is free; D. C.'s rate is $95.");
        assertThat(mask("Dana\n Carter", "Dana Carter")).isEqualTo("D. C.");
        // Whole words only in spaced scripts: "Danalyn" and "Carterville" stay.
        assertThat(mask("Worked with Danalyn in Carterville", "Dana Carter"))
                .isEqualTo("Worked with Danalyn in Carterville");
        assertThat(mask(null, "Dana Carter")).isNull();
    }

    @Test
    void accentsAndTheirAbsenceAreBothCaught() {
        assertThat(mask("José Ruiz, or Jose to the team, and JOSÉ on email", "José Ruiz"))
                .isEqualTo("J. R., or J. R. to the team, and J. R. on email");
        // Decomposed accent and full-width letters in the text.
        assertThat(mask("Jose\u0301 starts Monday; ＪＯＳＥ agreed", "José Ruiz"))
                .isEqualTo("J. R. starts Monday; J. R. agreed");
        // A zero-width space inside the name does not hide it.
        assertThat(mask("Jo\u200Bsé is ready", "José Ruiz")).isEqualTo("J. R. is ready");
    }

    @Test
    void typographicApostrophesAndHyphensAreTheSameAsPlainOnes() {
        assertThat(mask("O’Brien and O'Brien and o‘brien, Brien too", "Liam O’Brien"))
                .isEqualTo("L. O. and L. O. and L. O., L. O. too");
        assertThat(mask("OBrien, O Brien", "Liam O’Brien")).isEqualTo("L. O., L. O.");
        assertThat(mask("Annemarie or Anne Marie", "Anne‑Marie Dupont")).isEqualTo("A. D. or A. D.");
        assertThat(mask("Anne‑Marie (Anne-Marie, Anne–Marie) said Marie would", "Anne‑Marie Dupont"))
                .isEqualTo("A. D. (A. D., A. D.) said A. D. would");
    }

    @Test
    void scriptsWithoutSpacesAreMatchedInsideWords() {
        assertThat(mask("王小明有八年经验。小明可以周一开始", "王小明")).isEqualTo("王.有八年经验。王.可以周一开始");
        assertThat(mask("山田太郎さんは経験豊富", "山田 太郎")).isEqualTo("山. 太.さんは経験豊富");
    }

    @Test
    void koreanNamesAreMatchedBeforeParticlesAndOnTheirOwn() {
        assertThat(mask("김민수씨는 경력이 8년입니다. 민수가 월요일에 시작해요", "김민수"))
                .isEqualTo("김.씨는 경력이 8년입니다. 김.가 월요일에 시작해요");
        // Text that arrives decomposed (NFD jamo) is the same text.
        String nfd = java.text.Normalizer.normalize("김민수씨와 민수가", java.text.Normalizer.Form.NFD);
        assertThat(nfd).isNotEqualTo("김민수씨와 민수가");
        assertThat(java.text.Normalizer.normalize(mask(nfd, "김민수"), java.text.Normalizer.Form.NFC))
                .isEqualTo("김.씨와 김.가");
        assertThat(mask("김민수씨", java.text.Normalizer.normalize("김민수", java.text.Normalizer.Form.NFD)))
                .isEqualTo("김.씨");
        // A name written in two scripts: each part is masked as its own script needs.
        assertThat(mask("김민수(Minsu)는 Minsu 또는 민수, Minsuk is someone else", "김민수(Minsu)"))
                .isEqualTo("김.(김.)는 김. 또는 김., Minsuk is someone else");
        // Other syllables are left alone: no partial match on jamo.
        assertThat(mask("김치를 좋아하는 민지", "김민수")).isEqualTo("김치를 좋아하는 민지");
    }

    @Test
    void latinLettersThatDoNotDecomposeAreFolded() {
        assertThat(mask("Søren, Soren and SØREN", "Søren Kierkegaard")).isEqualTo("S. K., S. K. and S. K.");
        assertThat(mask("Lukasz or ŁUKASZ", "Łukasz Nowak")).isEqualTo("Ł. N. or Ł. N.");
        assertThat(mask("Dorde and Đorđe", "Đorđe Petrović")).isEqualTo("Đ. P. and Đ. P.");
        assertThat(mask("Strasse, STRASSE or Straße", "Anna Straße")).isEqualTo("A. S., A. S. or A. S.");
        assertThat(mask("Aegir and ÆGIR", "Ægir Þórsson")).isEqualTo("Æ. Þ. and Æ. Þ.");
        assertThat(mask("Thorsson", "Ægir Þórsson")).isEqualTo("Æ. Þ.");
    }

    @Test
    void bothPathsMaskTheNameOnRecordAndTheTypedName() {
        assertThat(NameMask.names("Robert Smith", "Bobby")).containsExactly("Robert Smith", "Bobby");
        assertThat(NameMask.names("Robert Smith", "Robert Smith")).containsExactly("Robert Smith");
        assertThat(NameMask.names("Robert Smith", null)).containsExactly("Robert Smith");
        assertThat(NameMask.mask("Bobby and Robert", NameMask.names("Robert Smith", "Bobby")))
                .isEqualTo("R. S. and R. S.");
    }

    @Test
    void oneCharacterNamePartsDoNotGarbleTheSummary() {
        // 明 alone is "bright" (明天 is "tomorrow"); only the whole name 李明 is masked.
        assertThat(mask("明天李明来面试，李明很有经验", "李 明")).isEqualTo("明天李. 明.来面试，李. 明.很有经验");
        // A one-letter Latin part is never matched: "A" stays in "A strong Java developer".
        assertThat(mask("A strong Java developer; Smith leads teams", "A Smith")).isEqualTo("A strong Java developer; A. S. leads teams");
    }

    @Test
    void aNameThatCannotBeMaskedReliablyIsRefused() {
        assertThatThrownBy(() -> NameMask.check(List.of("")))
                .isInstanceOf(ApplicationException.class);
        assertThatThrownBy(() -> NameMask.check(List.of("J.")))
                .isInstanceOf(ApplicationException.class)
                .hasMessageContaining("initials only");
        NameMask.check(List.of("J. Smith"));
        // A one-character name in an unspaced script would mask that character everywhere: refused.
        assertThatThrownBy(() -> NameMask.check(List.of("王"))).isInstanceOf(ApplicationException.class);
        NameMask.check(List.of("王 明"));
    }

    /** The recruiter app's weekly update uses the same rules; both read this fixture. */
    @Test
    void initialsMatchTheSharedFixtureTheRecruiterAppAlsoUses() throws Exception {
        var fixture = new com.fasterxml.jackson.databind.ObjectMapper().readTree(
                java.nio.file.Path.of("../../packages/shared-contracts/fixtures/name-initials.json").toFile());
        assertThat(fixture.get("cases").size()).isGreaterThan(5);
        for (var c : fixture.get("cases")) {
            String name = c.get("name").asText();
            if (c.path("nfd").asBoolean(false)) name = java.text.Normalizer.normalize(name, java.text.Normalizer.Form.NFD);
            assertThat(NameMask.initials(name)).as(c.get("name").asText()).isEqualTo(c.get("initials").asText());
        }
    }

    @Test
    void initialsUseTheFirstAndLastName() {
        assertThat(NameMask.initials("Dana Carter")).isEqualTo("D. C.");
        assertThat(NameMask.initials("  mary ann van berg ")).isEqualTo("M. B.");
        assertThat(NameMask.initials("Madonna")).isEqualTo("M.");
        assertThat(NameMask.initials("Élodie Ørsted")).isEqualTo("É. Ø.");
        assertThat(NameMask.initials("Anne‑Marie Dupont")).isEqualTo("A. D.");
    }
}
