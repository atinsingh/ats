package com.jobocate.application.mail;

import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import org.springframework.http.HttpStatus;

final class MailErrors {

    private MailErrors() {}

    static ApplicationException invalid(String message) {
        return new ApplicationException(ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, message);
    }

    static ApplicationException conflict(String code, String message) {
        return new ApplicationException(code, HttpStatus.CONFLICT, message);
    }

    static ApplicationException notFound(String code, String message) {
        return new ApplicationException(code, HttpStatus.NOT_FOUND, message);
    }

    static ApplicationException notConfigured() {
        return new ApplicationException(ApplicationErrorCodes.MAIL_NOT_CONFIGURED, HttpStatus.SERVICE_UNAVAILABLE,
                "Sending from your own domain is not set up on this Insyght yet.");
    }
}
