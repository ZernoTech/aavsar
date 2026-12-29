package com.zernotech.aavsar.auth;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@Profile("runtime")
@RequestMapping("/api/auth")
class SessionController {
    private final WorkspaceSessions sessions;

    SessionController(WorkspaceSessions sessions) {
        this.sessions = sessions;
    }

    @GetMapping("/sessions")
    Map<String, Object> list(Authentication auth, HttpServletRequest request) {
        return sessions.list(auth, request);
    }

    @DeleteMapping("/sessions/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void revoke(Authentication auth, HttpServletRequest request, @PathVariable UUID id) {
        sessions.revoke(auth, request, id);
    }

    @DeleteMapping("/sessions/others")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void revokeOthers(Authentication auth, HttpServletRequest request) {
        sessions.revokeOthers(auth, request);
    }
}
