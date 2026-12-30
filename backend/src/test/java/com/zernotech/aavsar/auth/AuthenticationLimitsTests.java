package com.zernotech.aavsar.auth;

import java.time.Clock;
import java.time.Instant;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AuthenticationLimitsTests {
    private final Clock clock = mock(Clock.class);
    private final AuthenticationLimits limits = new AuthenticationLimits(clock);

    private int attempt(String user, boolean success) throws Exception {
        var request = new MockHttpServletRequest("POST", "/login");
        request.addHeader("X-Forwarded-For", "192.0.2." + Math.floorMod(user.hashCode(),254));
        request.addHeader("Forwarded", "for=192.0.2." + Math.floorMod(user.hashCode(),254));
        request.setParameter("username", user);
        var response = new MockHttpServletResponse();
        limits.passwordFilter("/login", true).doFilter(request, response, (req, res) -> {
            if (success) limits.passwordAccepted(request);
            response.setStatus(success ? 204 : 401);
        });
        return response.getStatus();
    }

    @Test void passwordSuccessClearsIdentityAndBlockedRequestsDoNotExtendWindow() throws Exception {
        when(clock.instant()).thenReturn(Instant.EPOCH);
        for (int i=0; i<4; i++) assertEquals(401, attempt("first", false));
        assertEquals(204, attempt("first", true));
        for (int i=0; i<5; i++) assertEquals(401, attempt("first", false));
        when(clock.instant()).thenReturn(Instant.ofEpochSecond(899));
        assertEquals(429, attempt(" FIRST ", true));
        when(clock.instant()).thenReturn(Instant.ofEpochSecond(900));
        assertEquals(204, attempt("first", true));
    }

    @Test void sharedClientLimitsApplyAcrossIdentities() throws Exception {
        when(clock.instant()).thenReturn(Instant.EPOCH);
        var request = new MockHttpServletRequest();
        for (int i=0; i<30; i++) {
            assertEquals(401, attempt("user" + i, false));
            limits.send(i + "@example.test", request);
        }
        assertEquals(429, attempt("another", false));
        assertThrows(ResponseStatusException.class, () -> limits.send("other@example.test", request));
        request.setRemoteAddr("192.0.2.2");
        limits.send("other@example.test", request);
        when(clock.instant()).thenReturn(Instant.ofEpochSecond(3600));
        limits.send("other@example.test", new MockHttpServletRequest());
    }

    @Test void verificationBudgetIsAtomicAndReopensAfterOneMinute() throws Exception {
        when(clock.instant()).thenReturn(Instant.EPOCH);
        var accepted = new AtomicInteger();
        try (var pool = Executors.newFixedThreadPool(8)) {
            var tasks = new java.util.ArrayList<java.util.concurrent.Future<?>>();
            for (int i=0; i<40; i++) tasks.add(pool.submit(() -> {
                try {
                    limits.verify("owner@example.test", new MockHttpServletRequest());
                    accepted.incrementAndGet();
                } catch (ResponseStatusException ex) {
                    assertEquals(429, ex.getStatusCode().value());
                    assertEquals("60", ex.getHeaders().getFirst("Retry-After"));
                }
            }));
            for (var task : tasks) task.get();
        }
        assertEquals(15, accepted.get());
        when(clock.instant()).thenReturn(Instant.ofEpochSecond(60));
        limits.verify("owner@example.test", new MockHttpServletRequest());
    }
}
