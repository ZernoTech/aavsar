package com.zernotech.aavsar.tenancy;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class HostedDatabaseCheckTests {
    @Test void enforceQualifiedServerLineAndPatchLevel() {
        assertFalse(HostedDatabaseCheck.supported(null));
        assertFalse(HostedDatabaseCheck.supported(160013));
        assertFalse(HostedDatabaseCheck.supported(160015));
        assertTrue(HostedDatabaseCheck.supported(160016));
        assertTrue(HostedDatabaseCheck.supported(160017));
        assertFalse(HostedDatabaseCheck.supported(170000));
    }
}
