package com.zernotech.aavsar.auth;

import jakarta.servlet.Filter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.time.Clock;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * Per-process admission limits before password hashing and mail delivery.
 * Database limits still enforce OTP lifetime, attempts and per-purpose quotas.
 */
@Component
final class AuthenticationLimits {
    private static final int MAX_KEYS = 20_000;
    private static final String RESERVATION = AuthenticationLimits.class.getName();
    private final Clock clock;
    private final Map<String, Window> windows = new HashMap<>();
    private long nextCleanup;

    AuthenticationLimits() { this(Clock.systemUTC()); }
    AuthenticationLimits(Clock clock) { this.clock = clock; }

    private static final class Window {
        final long end;
        int count;
        Window(long end) { this.end = end; }
    }

    private record Reservation(String identity, Window account, Window network) {}

    // Reserve both counters atomically so concurrent submissions cannot all pass.
    private synchronized Reservation reserve(String identity, int accountLimit, String network,
                                            int networkLimit, int seconds) {
        long now = clock.instant().getEpochSecond();
        if (now >= nextCleanup) {
            windows.values().removeIf(window -> window.end <= now);
            nextCleanup = now + 60;
        }
        Window account = windows.get(identity);
        Window client = windows.get(network);
        if (account == null || account.end <= now) account = new Window(now + seconds);
        if (client == null || client.end <= now) client = new Window(now + seconds);
        long retry = 0;
        if (account.count >= accountLimit) retry = account.end - now;
        if (client.count >= networkLimit) retry = Math.max(retry, client.end - now);
        if (windows.size() + (windows.containsKey(identity) ? 0 : 1)
                + (windows.containsKey(network) ? 0 : 1) > MAX_KEYS) {
            retry = Math.max(retry, nextCleanup - now);
        }
        if (retry > 0) throw new Limited(retry);
        windows.put(identity, account);
        windows.put(network, client);
        account.count++;
        client.count++;
        return new Reservation(identity, account, client);
    }

    private static final class Limited extends ResponseStatusException {
        final String retry;
        Limited(long seconds) {
            super(HttpStatus.TOO_MANY_REQUESTS);
            retry = Long.toString(seconds);
        }
        @Override public org.springframework.http.HttpHeaders getHeaders() {
            var headers = new org.springframework.http.HttpHeaders();
            headers.set("Retry-After", retry);
            return headers;
        }
    }

    Filter passwordFilter(String path, boolean platform) {
        var login = PathPatternRequestMatcher.withDefaults().matcher(HttpMethod.POST, path);
        return (request, response, chain) -> {
            var http = (HttpServletRequest) request;
            if (login.matches(http)) {
                String user = http.getParameter("username");
                String identity = user == null || user.length() > 254 ? "" : user.trim().strip();
                // The platform and runtime have separate application contexts.
                String key = identity.toLowerCase(Locale.ROOT);
                try {
                    http.setAttribute(RESERVATION, reserve("password:" + key, 5,
                        "password-ip:" + http.getRemoteAddr(), 30, 900));
                } catch (Limited limit) {
                    var out = (HttpServletResponse) response;
                    out.setStatus(429);
                    out.setHeader("Retry-After", limit.retry);
                    out.setContentType("text/plain;charset=UTF-8");
                    out.getWriter().write("Too many sign-in attempts. Try again in " + limit.retry + " seconds."
                        + (platform ? " Return to the sign-in page to retry." : ""));
                    return;
                }
            }
            chain.doFilter(request, response);
        };
    }

    synchronized void passwordAccepted(HttpServletRequest request) {
        if (request.getAttribute(RESERVATION) instanceof Reservation attempt) {
            windows.remove(attempt.identity(), attempt.account());
            attempt.network().count--;
            request.removeAttribute(RESERVATION);
        }
    }

    void send(String email, HttpServletRequest request) {
        reserve("send:" + email, 8, "send-ip:" + request.getRemoteAddr(), 30, 3600);
    }

    void verify(String email, HttpServletRequest request) {
        reserve("verify:" + email.strip().toLowerCase(Locale.ROOT), 15,
            "verify-ip:" + request.getRemoteAddr(), 60, 60);
    }
}
