package com.jobocate.application.mail;

import java.util.List;

/** Hands a finished, signed message to notification-service's SMTP relay (IATS-273). */
public interface MailRelay {

    /** Returns the provider's id. Throws MailRelayException when the relay refused or could not be reached. */
    String send(String envelopeFrom, List<String> recipients, byte[] raw, String correlationId);

    class MailRelayException extends RuntimeException {
        public MailRelayException(String message) {
            super(message);
        }
    }
}
