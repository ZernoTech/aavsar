package com.zernotech.aavsar.auth;

import java.time.Instant;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class WorkspaceSessionsTests {
    @Test void inactivityAndAbsoluteAgeHaveIndependentDeadlines() {
        var start = Instant.EPOCH;
        assertFalse(WorkspaceSessions.expired(start, start, start.plusSeconds(1799)));
        assertTrue(WorkspaceSessions.expired(start, start, start.plusSeconds(1800)));
        assertFalse(WorkspaceSessions.expired(start, start.plusSeconds(43190), start.plusSeconds(43199)));
        assertTrue(WorkspaceSessions.expired(start, start.plusSeconds(43190), start.plusSeconds(43200)));
    }

    @Test void displayLabelDiscardsUntrustedDetails() {
        assertEquals("Edge on Windows", WorkspaceSessions.device("Windows Chrome/123 Edg/123 extra"));
        assertEquals("Browser on Unknown device", WorkspaceSessions.device(null));
    }
}
