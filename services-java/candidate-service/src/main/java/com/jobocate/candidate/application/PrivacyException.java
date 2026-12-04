package com.jobocate.candidate.application;

import org.springframework.http.HttpStatus;

/** Thrown by {@link PrivacyService}; mapped to an HTTP status by the exception handler. */
public class PrivacyException extends RuntimeException {

    public enum Kind {
        NOT_FOUND(HttpStatus.NOT_FOUND, "privacy_request_not_found"),
        CANDIDATE_NOT_FOUND(HttpStatus.NOT_FOUND, "CANDIDATE_NOT_FOUND"),
        WRONG_STATE(HttpStatus.CONFLICT, "privacy_request_wrong_state"),
        VALIDATION_FAILED(HttpStatus.UNPROCESSABLE_ENTITY, "privacy_request_invalid"),
        STORAGE_FAILURE(HttpStatus.BAD_GATEWAY, "privacy_storage_failed");

        private final HttpStatus http;
        private final String code;

        Kind(HttpStatus http, String code) {
            this.http = http;
            this.code = code;
        }

        public HttpStatus http() {
            return http;
        }

        public String code() {
            return code;
        }
    }

    private final Kind kind;

    public PrivacyException(Kind kind, String message) {
        super(message);
        this.kind = kind;
    }

    public Kind getKind() {
        return kind;
    }
}
