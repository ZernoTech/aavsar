package com.zernotech.aavsar.auth;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class OwnerPasswordTests {
    private final OwnerPassword.Validator validator = new OwnerPassword.Validator();

    @Test void acceptsLengthBoundariesSpacesAndUnicodeWithoutComposition() {
        assertTrue(validator.isValid("twelve blue sky",null));
        assertTrue(validator.isValid("lanterns over a silent lake",null));
        assertTrue(validator.isValid("x".repeat(127)+"🌿",null));
        assertFalse(validator.isValid("x".repeat(128)+"🌿",null));
        assertFalse(validator.isValid("twelve blue sk",null));
        assertFalse(validator.isValid("ab".repeat(6)+"🌿",null));
    }

    @Test void rejectsCommonAndRepeatedPasswordsLocally() {
        assertFalse(validator.isValid(null,null));
        for (String phrase : new String[]{" ".repeat(20),"Password123456789!","aavsar-aavsar-aavsar",
                "11111111111111111","QwertyUiop123456","correct horse battery staple"}) {
            assertFalse(validator.isValid(phrase,null));
        }
    }
}
