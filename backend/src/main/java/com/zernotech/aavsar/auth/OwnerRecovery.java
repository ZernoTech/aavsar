package com.zernotech.aavsar.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@Profile("runtime")
@RequestMapping("/api/auth")
class OwnerRecovery {
    private final RecoveryService service;

    OwnerRecovery(RecoveryService service) {
        this.service = service;
    }

    @PostMapping("/send-login-code")
    @ResponseStatus(HttpStatus.ACCEPTED)
    Map<String, Boolean> sendLoginCode(@Valid @RequestBody RecoveryService.Request request,
            HttpServletRequest http) {
        return service.sendLoginCode(request, http);
    }

    @PostMapping("/login-code")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void loginCode(@Valid @RequestBody RecoveryService.LoginCode request,
            HttpServletRequest http, HttpServletResponse response) {
        service.loginCode(request, http, response);
    }

    @PostMapping("/forgot")
    @ResponseStatus(HttpStatus.ACCEPTED)
    Map<String, Object> forgot(@Valid @RequestBody RecoveryService.Request request,
            HttpServletRequest http) {
        return service.forgot(request, http);
    }

    @PostMapping("/reset")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void reset(@Valid @RequestBody RecoveryService.Reset request,
            HttpServletRequest http) {
        service.reset(request, http);
    }
}
