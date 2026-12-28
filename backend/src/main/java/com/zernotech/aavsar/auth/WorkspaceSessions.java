package com.zernotech.aavsar.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSessionBindingEvent;
import jakarta.servlet.http.HttpSessionBindingListener;
import java.time.Duration;
import java.time.Instant;
import java.util.Comparator;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@Profile("runtime")
@RequestMapping("/api/auth")
class WorkspaceSessions {
    static final Duration IDLE = Duration.ofMinutes(30);
    static final Duration MAX_AGE = Duration.ofHours(12);
    private static final String KEY = WorkspaceSessions.class.getName();
    private final JdbcTemplate db;
    // This registry lives as long as the embedded server's HTTP sessions.
    private final Map<UUID, Entry> owners = new ConcurrentHashMap<>();

    WorkspaceSessions(JdbcTemplate db) { this.db = db; }

    static boolean expired(Instant started, Instant last, Instant now) {
        return !now.isBefore(last.plus(IDLE)) || !now.isBefore(started.plus(MAX_AGE));
    }

    static String device(String header) {
        String ua = header == null ? "" : header.toLowerCase(Locale.ROOT);
        String browser = ua.contains("edg/") ? "Edge" : ua.contains("firefox/") ? "Firefox"
            : ua.contains("chrome/") || ua.contains("crios/") ? "Chrome"
            : ua.contains("safari/") ? "Safari" : "Browser";
        String os = ua.contains("android") ? "Android" : ua.contains("iphone") ? "iPhone"
            : ua.contains("ipad") ? "iPad" : ua.contains("windows") ? "Windows"
            : ua.contains("macintosh") ? "macOS" : ua.contains("linux") ? "Linux" : "Unknown device";
        return browser + " on " + os;
    }

    private static String version(Authentication auth) {
        return auth.getAuthorities().stream().map(a -> a.getAuthority())
            .filter(a -> a.startsWith("VERSION_")).findFirst().orElse(null);
    }

    private void audit(String principal, String event, String device) {
        String[] ids = principal.split(":");
        db.queryForObject("select public.record_owner_event(?,?,?,?)", Object.class,
            UUID.fromString(ids[0]), UUID.fromString(ids[1]), event, device);
    }

    void failed(String email, String event, HttpServletRequest request) {
        if (email == null || email.length() > 254 || !email.contains("@")) return;
        db.queryForList("""
            select public.record_owner_event(account_id,business_id,?,?)
            from public.owner_login(?)
            """, event, device(request.getHeader("User-Agent")), email.strip());
    }

    record Device(UUID id, String label, String method, Instant started, Instant last, boolean current) {}

    private final class Entry implements HttpSessionBindingListener {
        final UUID id = UUID.randomUUID(); // Independent of the servlet session cookie.
        final String principal, stamp, label, method;
        final Instant started = Instant.now();
        volatile Instant last = started;
        volatile boolean ended;

        Entry(Authentication auth, String label, String method) {
            principal = auth.getName();
            stamp = version(auth);
            this.label = label;
            this.method = method;
        }

        boolean belongsTo(Authentication auth) {
            return principal.equals(auth.getName()) && java.util.Objects.equals(stamp, version(auth));
        }

        synchronized boolean touch(Instant now, boolean interactive) {
            if (ended) return false;
            if (expired(started, last, now)) {
                end("TIMEOUT");
                return false;
            }
            if (interactive && now.isAfter(last)) last = now;
            return true;
        }

        synchronized boolean end(String reason) {
            if (ended) return false;
            ended = true;
            if (owners.remove(id, this) && reason != null) audit(principal, reason, label);
            return true;
        }

        @Override public void valueUnbound(HttpSessionBindingEvent event) {
            end(expired(started, last, Instant.now()) ? "TIMEOUT" : null);
        }
    }

    void start(HttpServletRequest request, Authentication auth, String method) {
        var session = request.getSession();
        var entry = new Entry(auth, device(request.getHeader("User-Agent")), method);
        try {
            if (entry.stamp != null) {
                audit(entry.principal, method, entry.label);
                owners.put(entry.id, entry);
            }
            session.setAttribute(KEY, entry);
        } catch (RuntimeException ex) {
            owners.remove(entry.id);
            session.invalidate();
            throw ex;
        }
    }

    private Entry entry(HttpServletRequest request) {
        var session = request.getSession(false);
        return session == null ? null : (Entry) session.getAttribute(KEY);
    }

    boolean valid(HttpServletRequest request, Authentication auth) {
        var entry = entry(request);
        return entry != null && entry.belongsTo(auth) &&
            entry.touch(Instant.now(), !"1".equals(request.getHeader("X-Aavsar-Background")));
    }

    void logout(HttpServletRequest request) {
        var entry = entry(request);
        if (entry != null) entry.end("SIGNED_OUT");
    }

    @GetMapping("/sessions")
    @Transactional
    public Map<String,Object> list(Authentication auth, HttpServletRequest request) {
        Entry current = entry(request);
        String[] ids = auth.getName().split(":");
        db.queryForMap("select set_config('aavsar.user_id',?,true),set_config('aavsar.tenant_id',?,true)", ids[0], ids[1]);
        var devices = owners.values().stream().filter(e -> e.belongsTo(auth) && e.touch(Instant.now(), false))
            .map(e -> new Device(e.id,e.label,e.method,e.started,e.last,e == current))
            .sorted(Comparator.comparing(Device::current).thenComparing(Device::last).reversed()).toList();
        var history = db.queryForList("""
            select event,device,occurred_at as at from public.owner_auth_history
            where tenant_id=aavsar_tenant_id() and user_id=aavsar_user_id()
            order by occurred_at desc,id desc limit 50
            """);
        return Map.of("devices", devices, "history", history);
    }

    @DeleteMapping("/sessions/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void revoke(Authentication auth, HttpServletRequest request, @PathVariable UUID id) {
        var target = owners.get(id);
        if (target == null || !target.belongsTo(auth) || target == entry(request)
                || !target.end("REMOTE_SIGN_OUT")) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    @DeleteMapping("/sessions/others")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void revokeOthers(Authentication auth, HttpServletRequest request) {
        var current = entry(request);
        owners.values().stream().filter(e -> e != current && e.belongsTo(auth))
            .forEach(e -> e.end("REMOTE_SIGN_OUT"));
    }
}
