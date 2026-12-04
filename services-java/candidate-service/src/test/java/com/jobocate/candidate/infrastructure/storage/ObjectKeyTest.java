package com.jobocate.candidate.infrastructure.storage;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** IATS-231: object keys keep the extension only, never the person's file name. */
class ObjectKeyTest {

    @Test
    void onlyAShortExtensionIsKept() {
        assertThat(S3ResumeStorage.extension("Jordan Example Resume 2026.PDF")).isEqualTo(".pdf");
        assertThat(S3ResumeStorage.extension("cv.docx")).isEqualTo(".docx");
        assertThat(S3ResumeStorage.extension("no-extension")).isEmpty();
        assertThat(S3ResumeStorage.extension("weird.<script>")).isEmpty();
        assertThat(S3ResumeStorage.extension(null)).isEmpty();
    }
}
