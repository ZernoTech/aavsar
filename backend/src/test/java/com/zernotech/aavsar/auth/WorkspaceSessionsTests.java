package com.zernotech.aavsar.auth;

import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.AuthorityUtils;
import static org.mockito.Mockito.*;
import static org.junit.jupiter.api.Assertions.*;

class WorkspaceSessionsTests {
    @Test void inactivityAndAbsoluteAgeHaveIndependentDeadlines() {
        var start = Instant.EPOCH;
        assertFalse(WorkspaceSessions.expired(start, start, start.plusSeconds(1799)));
        assertTrue(WorkspaceSessions.expired(start, start, start.plusSeconds(1800)));
        assertFalse(WorkspaceSessions.expired(start, start.plusSeconds(43190), start.plusSeconds(43199)));
        assertTrue(WorkspaceSessions.expired(start, start.plusSeconds(43190), start.plusSeconds(43200)));
    }

    @Test void backgroundRequestsCannotKeepAnIdleStaffSessionAlive() {
        var sessions = new WorkspaceSessions(null, null); // Staff sessions do not issue owner audit writes.
        var auth = UsernamePasswordAuthenticationToken.authenticated("fixture", null,
                AuthorityUtils.createAuthorityList("ROLE_STAFF"));
        var background = new MockHttpServletRequest();
        var interactive = new MockHttpServletRequest();
        var start = Instant.EPOCH;
        var at1799 = start.plusSeconds(1799);
        var at1800 = start.plusSeconds(1800);
        try (var clock = mockStatic(Instant.class, CALLS_REAL_METHODS)) {
            clock.when(Instant::now).thenReturn(start);
            sessions.start(background, auth, "PASSWORD");
            sessions.start(interactive, auth, "PASSWORD");
            background.addHeader("X-Aavsar-Background", "1");
            clock.when(Instant::now).thenReturn(at1799);
            assertTrue(sessions.valid(background, auth));
            assertTrue(sessions.valid(interactive, auth));
            clock.when(Instant::now).thenReturn(at1800);
            assertFalse(sessions.valid(background, auth));
            background.removeHeader("X-Aavsar-Background");
            assertFalse(sessions.valid(background, auth));
            assertTrue(sessions.valid(interactive, auth));
            sessions.logout(interactive);
            assertFalse(sessions.valid(interactive, auth));
        }
    }

    @Test void displayLabelDiscardsUntrustedDetails() {
        assertEquals("Edge on Windows", WorkspaceSessions.device("Windows Chrome/123 Edg/123 extra"));
        assertEquals("Browser on Unknown device", WorkspaceSessions.device(null));
    }
}
