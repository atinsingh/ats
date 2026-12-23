package com.jobocate.application.mail;

import java.util.List;

/** DNS lookups for checking an agency's records (IATS-273). Tests use a fake. */
public interface DnsResolver {

    /** TXT records at {@code name}, each with its strings joined. Empty when none. */
    List<String> txt(String name) throws DnsException;

    /** MX hosts at {@code name}, lower case, without the trailing dot. Empty when none. */
    List<String> mx(String name) throws DnsException;

    class DnsException extends Exception {
        public DnsException(String message, Throwable cause) {
            super(message, cause);
        }
    }
}
