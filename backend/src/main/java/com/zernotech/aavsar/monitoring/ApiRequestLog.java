package com.zernotech.aavsar.monitoring;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
@Profile({"runtime", "platform"})
@Order(-110) // Include time spent in the security chain.
class ApiRequestLog extends OncePerRequestFilter {
    private static final Logger log = LoggerFactory.getLogger(ApiRequestLog.class);

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        long start = System.nanoTime();
        boolean completed = false;
        try {
            chain.doFilter(request, response);
            completed = true;
        } finally {
            int status = completed ? response.getStatus() : 500;
            long elapsed = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start);
            if (status >= 500 || elapsed >= 2000) {
                // Never interpolate a raw URL, exception, header, parameter or principal.
                log.warn("Request area={} status={} duration_ms={}", area(request.getRequestURI()), status, elapsed);
            }
        }
    }

    private static String area(String path) {
        if (path.equals("/api/bookings/reports")) return "reports";
        if (path.startsWith("/api/calendar/")) return "calendar";
        if (path.startsWith("/api/auth/") || path.equals("/login")) return "authentication";
        if (path.startsWith("/api/")) return "workspace";
        if (path.startsWith("/platform/")) return "platform";
        if (path.startsWith("/actuator/")) return "monitoring";
        return "other";
    }
}
