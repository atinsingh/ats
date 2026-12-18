package com.jobocate.application.integration.bullhorn;

/** A Bullhorn call failed. The message never carries tokens or passwords. */
public class BullhornException extends RuntimeException {
    private final int status;

    public BullhornException(String message, int status) {
        super(message);
        this.status = status;
    }

    public int status() {
        return status;
    }
}
