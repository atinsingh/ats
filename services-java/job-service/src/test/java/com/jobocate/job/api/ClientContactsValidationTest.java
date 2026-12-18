package com.jobocate.job.api;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

/** Plain checks on contact fields; no database needed. */
class ClientContactsValidationTest {

    @Test
    void namesAreTrimmedAndRequired() {
        assertEquals("Dana Lee", ClientContactsController.name("  Dana Lee "));
        assertThrows(ResponseStatusException.class, () -> ClientContactsController.name("  "));
        assertThrows(ResponseStatusException.class, () -> ClientContactsController.name("x".repeat(161)));
    }

    @Test
    void emailAndPhoneAreOptionalButChecked() {
        assertNull(ClientContactsController.email(""));
        assertEquals("a@b.co", ClientContactsController.email(" a@b.co "));
        assertThrows(ResponseStatusException.class, () -> ClientContactsController.email("a@b"));
        assertEquals("+1 (416) 555-0100", ClientContactsController.phone("+1 (416) 555-0100"));
        assertThrows(ResponseStatusException.class, () -> ClientContactsController.phone("call me"));
    }

    @Test
    void rolesAreAFixedList() {
        assertEquals("MSP", ClientContactsController.role("MSP"));
        assertThrows(ResponseStatusException.class, () -> ClientContactsController.role("BOSS"));
    }
}
