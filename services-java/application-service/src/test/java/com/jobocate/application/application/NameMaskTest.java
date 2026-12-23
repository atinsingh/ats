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
    void aNameThatCannotBeMaskedReliablyIsRefused() {
        assertThatThrownBy(() -> NameMask.check(List.of("")))
                .isInstanceOf(ApplicationException.class);
        assertThatThrownBy(() -> NameMask.check(List.of("J.")))
                .isInstanceOf(ApplicationException.class)
                .hasMessageContaining("initials only");
        NameMask.check(List.of("J. Smith"));
        NameMask.check(List.of("王"));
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
